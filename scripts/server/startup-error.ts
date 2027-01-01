export async function handleStartupError(error: NodeJS.ErrnoException, address: string, port: number) {
  if (error.code === "EADDRINUSE") {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3000);
    try {
      const response = await fetch(address + "/events", { signal: controller.signal });
      if (response.status === 401) {
        console.log("Панель уже запущена. Обновите страницу " + address);
        return;
      }
      if (response.ok && response.headers.get("content-type")?.startsWith("text/event-stream")) {
        const reader = response.body!.getReader();
        const decoder = new TextDecoder();
        let data = "";
        while (!data.includes("\n\n")) {
          const { value, done } = await reader.read();
          if (done) break;
          data += decoder.decode(value, { stream: true });
        }
        const chunk = data.split("\n\n").find((line) => line.startsWith("data: "));
        const event = chunk ? JSON.parse(chunk.slice(6)) : null;
        if (event && typeof event.online === "boolean" && typeof event.lastRead === "number" && "latest" in event) {
          console.log("Панель уже запущена. Обновите страницу " + address);
          return;
        }
      }
    } catch {
      // A different service may own the port.
    } finally {
      clearTimeout(timer);
      controller.abort();
    }
    console.error("Порт " + port + " занят. Проверьте, какая программа его использует.");
  } else {
    console.error("Ошибка запуска панели", error.code);
  }
  process.exitCode = 1;
}
