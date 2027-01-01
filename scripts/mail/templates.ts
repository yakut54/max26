export type MailTemplate = "confirm_email" | "reset_password";

export function renderMail(template: MailTemplate, appUrl: string, token: string) {
  const link = template === "confirm_email"
    ? appUrl + "/confirm-email?token=" + encodeURIComponent(token)
    : appUrl + "/reset-password?token=" + encodeURIComponent(token);
  if (template === "confirm_email") {
    return {
      subject: "Подтвердите почту в max26",
      text: "Здравствуйте!\n\nПодтвердите почту по ссылке. Ссылка действует 24 часа.\n\n"
        + link + "\n\nЕсли вы не регистрировались, удалите это письмо.\n",
    };
  }
  return {
    subject: "Восстановление пароля в max26",
    text: "Здравствуйте!\n\nСсылка для нового пароля действует 30 минут.\n\n"
      + link + "\n\nЕсли вы не запрашивали восстановление, удалите это письмо.\n",
  };
}
