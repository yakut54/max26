// Center-crops the selected photo to a square and limits the longest side.
export async function cropAvatarToDataUrl(file: File, maxSide = 512) {
  const bitmap = await createImageBitmap(file);
  try {
    const side = Math.min(bitmap.width, bitmap.height);
    const output = Math.min(maxSide, side);
    const canvas = document.createElement("canvas");
    canvas.width = output;
    canvas.height = output;
    const context = canvas.getContext("2d");
    if (!context) throw Error("Не удалось обработать изображение.");
    context.drawImage(
      bitmap,
      (bitmap.width - side) / 2,
      (bitmap.height - side) / 2,
      side,
      side,
      0,
      0,
      output,
      output,
    );
    return canvas.toDataURL("image/png");
  } finally {
    bitmap.close();
  }
}
