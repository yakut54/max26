import type { Page } from "playwright";

export function maxLocators(page: Page) {
  const chats = page.getByRole("complementary", { name: "Chats", exact: true });
  const globalHeader = chats.getByText("Global search", { exact: true });
  return {
    settings: page.getByRole("button", { name: "Settings", exact: true }),
    security: page.getByRole("button", { name: "Security", exact: true }),
    all: page.getByRole("button", { name: "All", exact: true }),
    settingsHeading: page.getByRole("heading", { name: "Settings", exact: true }),
    safeMode: page.getByText("Safe mode", { exact: true }).locator("..").locator("..").getByRole("switch"),
    search: chats.getByRole("textbox", { name: "Search", exact: true }),
    clear: chats.getByRole("button", { name: "Clear", exact: true }),
    globalHeader,
    // The observed search labels and result buttons are siblings in the chat panel.
    globalRows: globalHeader.locator("xpath=following-sibling::button[not(preceding-sibling::span[normalize-space(.)='Messages'])]"),
    globalMore: globalHeader.locator("xpath=following-sibling::div[not(preceding-sibling::span[normalize-space(.)='Messages'])]").getByRole("button", { name: "Show more", exact: true }),
    localRows: globalHeader.locator("xpath=preceding-sibling::button"),
    noResults: chats.getByText("No results", { exact: true }),
    alert: page.getByRole("alert"),
    main: page.getByRole("main"),
  };
}
