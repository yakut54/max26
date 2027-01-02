import { z } from "zod";

const positiveId = z.int().positive();

export const adminRequest = z.union([
  z.strictObject({ action: z.literal("autopostEntryPreview"), entryId: positiveId }),
  z.strictObject({ action: z.literal("autopostLinkPreview"), url: z.string().url().max(2048) }),
  z.strictObject({
    action: z.literal("eventLog"),
    filter: z.strictObject({
      scope: z.string(),
      level: z.string(),
      query: z.string().max(160),
      date: z.int().nonnegative().optional(),
      page: positiveId,
    }),
  }),
  z.strictObject({
    action: z.literal("mailingReview"),
    review: z.strictObject({
      chatId: z.string().regex(/^\/-\d+$/),
      campaign: positiveId,
      at: z.int().nonnegative(),
      choice: z.enum(["check", "published", "absent"]),
    }),
  }),
  z.looseObject({
    action: z.string().min(1).max(64),
    revision: z.int().nonnegative(),
  }),
]);
