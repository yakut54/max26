const common = new Set([
  "12345678", "123456789", "1234567890", "11111111", "00000000", "87654321",
  "password", "password1", "password123", "passw0rd", "qwerty123", "qwertyuiop",
  "abc12345", "abcd1234", "iloveyou", "welcome1", "admin123", "letmein1",
  "football", "monkey123", "dragon12", "sunshine", "princess", "trustno1",
  "qazwsxedc", "1q2w3e4r", "1qaz2wsx", "zaq12wsx", "qweasdzxc", "asdfghjk",
  "zxcvbnm1", "master12", "superman", "batman12", "starwars", "whatever",
  "freedom1", "shadow12", "michael1", "jennifer", "jordan23", "harley12",
  "ranger12", "buster12", "soccer12", "hockey12", "killer12", "george12",
]);

function normalize(password: string) {
  return password.toLowerCase().replace(/[^a-z0-9а-яё]/gi, "");
}

// Local blocklist keeps registration offline and deterministic in tests.
export function isCommonPassword(password: string) {
  const value = password.toLowerCase();
  const compact = normalize(password);
  if (common.has(value) || common.has(compact)) return true;
  return /^(.)\1{7,}$/u.test(value) || /^(?:0123456789|1234567890|qwertyuiop|asdfghjkl)/.test(value);
}
