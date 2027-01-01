export type PasswordStrength = {
  score: 0 | 1 | 2 | 3;
  label: string;
  tone: "danger" | "warning" | "success";
};

// A short local estimate: length plus character variety. No network calls.
export function passwordStrength(password: string): PasswordStrength {
  if (!password) return { score: 0, label: "Пароль не задан", tone: "danger" };
  const classes = [/[a-zа-яё]/i, /[A-ZА-ЯЁ]/, /\d/, /[^A-Za-zА-Яа-яЁё0-9]/]
    .filter((pattern) => pattern.test(password)).length;
  const length = [...password].length;
  let points = 0;
  if (length >= 8) points++;
  if (length >= 12) points++;
  if (length >= 16) points++;
  if (classes >= 2) points++;
  if (classes >= 3) points++;
  if (points <= 1) return { score: 1, label: "Стойкость: низкая", tone: "danger" };
  if (points <= 3) return { score: 2, label: "Стойкость: средняя", tone: "warning" };
  return { score: 3, label: "Стойкость: высокая", tone: "success" };
}
