import type { Mailing } from "./admin-model.ts";

export const maxBanners = 10;
export type BannerMode = "random" | "daily";

export function bannerDay(now: number) {
  return Math.floor((now + 7 * 3600000) / 86400000);
}

export function bannerVersions(item: Pick<Mailing,"version"|"extraBanners">) {
  return item.version ? [item.version, ...(item.extraBanners ?? [])] : [];
}

export function dailyBannerVersion(item: Mailing, now: number) {
  const versions = bannerVersions(item);
  if (versions.length < 2 || item.bannerMode !== "daily") return item.version;
  const day = bannerDay(now);
  const index = Math.max(0, day - (item.bannerStartDay ?? day)) % versions.length;
  return versions[index];
}

export function selectBanner(item: Mailing, now: number, next: string | undefined,
  previous: string | undefined, draw: (max: number) => number) {
  const versions = bannerVersions(item);
  if (versions.length < 2 || item.bannerMode === "daily") return dailyBannerVersion(item, now);
  if (next && versions.includes(next)) return next;
  const choices = versions.filter(version => version !== previous);
  return choices[draw(choices.length)];
}
