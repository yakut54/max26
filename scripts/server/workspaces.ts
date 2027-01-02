import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { AuthApi } from "../auth/service.ts";
import type { AuthUser } from "../auth/users.ts";
import { db } from "../db/catalog-data.ts";
import { LEGACY_WORKSPACE } from "../db/workspace.ts";
import { noStore, requireControl, requireSession } from "./auth-guard.ts";
import { createBrowserClient, type BrowserApi } from "./browser-client.ts";
import { createFeed } from "./feed.ts";

type Options = {
  browser?: BrowserApi;
  browserFor?: (workspace: string) => BrowserApi;
  startFeed?: boolean;
};

function createSpace(browser: BrowserApi, local: boolean) {
  const feed = createFeed(browser, local);
  return { browser, local, feed, changing: { value: false } };
}

export function createWorkspaces(options: Options) {
  const multi =
    !!options.browserFor ||
    (!options.browser &&
      (process.env.MAX26_MULTI === "1" ||
        process.env.NODE_ENV === "production"));
  const local = createSpace(options.browser ?? createBrowserClient(), true);
  const spaces = new Map<string, ReturnType<typeof createSpace>>();
  if (!multi && options.startFeed !== false) local.feed.start();

  async function isLocalOwner(user: AuthUser) {
    if (options.browser) return user.workspace === LEGACY_WORKSPACE;
    if (process.env.MAX26_LOCAL_OWNER)
      return user.workspace === process.env.MAX26_LOCAL_OWNER;
    const result = await db.query(
      "SELECT workspace FROM users WHERE confirmed_at IS NOT NULL LIMIT 2",
    );
    return result.rowCount === 1 && result.rows[0].workspace === user.workspace;
  }

  async function resolve(user: AuthUser) {
    if (!multi) return (await isLocalOwner(user)) ? local : undefined;
    const { workspace, maxLink } = user;
    if (
      !maxLink ||
      !/^https:\/\/max\.ru\/u\/[\w-]+$/.test(maxLink) ||
      !/^u-[a-f0-9]{20}$/.test(workspace)
    )
      return;
    const key = workspace;
    let space = spaces.get(key);
    if (!space) {
      const browser =
        options.browserFor?.(workspace) ??
        createBrowserClient("http://max26-" + workspace + ":8788", workspace);
      space = createSpace(browser, false);
      spaces.set(key, space);
    }
    return space;
  }

  async function access(
    auth: AuthApi,
    request: FastifyRequest,
    reply: FastifyReply,
    csrf = false,
  ) {
    const session = await requireSession(auth, request, reply, csrf);
    if (!session) return;
    const space = await resolve(session.ctx.user);
    if (!space || (!space.local && space.feed.state.latest?.config?.account !== session.ctx.user.maxLink)) {
      void reply.code(403).send({ error: "Подключите аккаунт MAX в профиле." });
      return;
    }
    if (options.startFeed !== false) space.feed.start();
    return { ...space, valid: async () => {
      const current = await auth.resolveSession(session.token);
      return current?.sessionId === session.ctx.sessionId && current.user.workspace === session.ctx.user.workspace;
    } };
  }

  function register(app: FastifyInstance, auth: AuthApi) {
    app.post("/api/max/connect", async (request, reply) => {
      if (!requireControl(request, reply)) return;
      const session = await requireSession(auth, request, reply, true);
      if (!session) return;
      const user = session.ctx.user;
      const space = await resolve(user);
      if (!space)
        return noStore(reply).send({ status: multi ? "missing" : "denied" });
      if (space.local) return noStore(reply).send({ status: "local" });
      try {
        const result = await space.browser.connect!(user.maxLink!);
        if (result.status === "ready") {
          await space.feed.poll();
          if (space.feed.state.latest?.config?.account !== user.maxLink)
            return noStore(reply).send({ status: "waiting" });
        }
        return noStore(reply).send(result);
      } catch {
        return noStore(reply).send({ status: "offline" });
      }
    });
  }

  async function health() {
    if (multi) {
      const database = await db.query("SELECT 1").then(
        () => true,
        () => false,
      );
      return { database, worker: null };
    }
    return local.browser
      .health()
      .catch(() => ({ database: false, worker: false }));
  }

  function stop() {
    local.feed.stop();
    for (const space of spaces.values()) space.feed.stop();
  }
  return {
    access,
    register,
    health,
    stop,
    feed: local.feed,
    browser: local.browser,
  };
}
