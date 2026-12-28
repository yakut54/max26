export function fileError(files: readonly File[], accept?: string, maxBytes?: number) {
  if (files.length !== 1) return "Выберите один файл.";
  const file = files[0];
  if (!file.size) return "Файл пуст. Выберите другой файл.";
  if (maxBytes !== undefined && file.size > maxBytes) {
    return "Размер файла превышает " + formatSize(maxBytes) + ".";
  }
  if (accept) {
    const type = file.type.toLowerCase();
    const name = file.name.toLowerCase();
    const matches = accept.toLowerCase().split(",").some(item => {
      const rule = item.trim();
      if (rule.startsWith(".")) return name.endsWith(rule);
      if (rule.endsWith("/*")) return type.startsWith(rule.slice(0, -1));
      return type === rule;
    });
    if (!matches) return "Неподходящий формат. Выберите файл из списка разрешённых.";
  }
}

export function formatSize(bytes: number) {
  const unit = bytes >= 1048576 ? 1048576 : bytes >= 1024 ? 1024 : 1;
  const suffix = unit === 1048576 ? "МБ" : unit === 1024 ? "КБ" : "Б";
  return (bytes / unit).toLocaleString("ru-RU", { maximumFractionDigits: 1 }) + " " + suffix;
}
