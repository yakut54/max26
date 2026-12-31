import { useState } from "react";
import { Banner, Button, FilePicker, PreviewImage, Select } from "../../ui/index.ts";
import { maxBanners, type BannerMode } from "../../../../scripts/admin/banners.ts";
import styles from "./MailingBanners.module.css";

export function bannerSrc(value: string) {
  return value.startsWith("data:") ? value : "/banner/" + value;
}

function readImage(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

type Props = {
  banners: string[];
  mode: BannerMode;
  active: boolean;
  busy: boolean;
  onChange: (values: string[]) => void;
  onMode: (mode: BannerMode) => void;
  onLoading: (loading: boolean) => void;
};

export function MailingBanners({banners,mode,active,busy,onChange,onMode,onLoading}: Props) {
  const [error,setError] = useState("");
  const add = async (files: File[]) => {
    onLoading(true);
    setError("");
    try {
      const images = await Promise.all(files.map(readImage));
      const next = [...banners,...images];
      if (new Set(next).size !== next.length) {
        setError("Этот баннер уже добавлен.");
        return;
      }
      onChange(next);
    } catch {
      setError("Не удалось прочитать баннеры. Выберите файлы ещё раз.");
    } finally {
      onLoading(false);
    }
  };

  return <div className={styles.field}>
    {banners.length < maxBanners && <FilePicker
      label={"Баннеры · " + banners.length + " из " + maxBanners}
      hint="JPEG, PNG или WebP до 5 МБ каждый"
      accept="image/jpeg,image/png,image/webp"
      maxBytes={5 * 1024 * 1024}
      maxFiles={maxBanners-banners.length}
      disabled={busy}
      onChecking={onLoading}
      onFiles={add}
      validate={async file => {
        try {
          const bitmap = await createImageBitmap(file);
          bitmap.close();
        } catch {
          return "Не удалось открыть " + file.name + ". Выберите другое изображение.";
        }
      }}
    />}
    {error && <span role="alert">{error}</span>}
    {banners.length > 0 && <div className={styles.grid}>
      {banners.map((value,index) => <div key={value} className={styles.tile}>
        <PreviewImage src={bannerSrc(value)} alt={"Баннер " + (index + 1)}/>
        <Button size="sm" variant="ghost" disabled={busy} aria-label={"Удалить баннер " + (index+1)}
          onClick={() => {
            setError("");
            onChange(banners.filter((_,i) => i !== index));
          }}>Убрать</Button>
      </div>)}
    </div>}
    {banners.length > 1 && <>
      <Select label="Смена баннеров" value={mode} disabled={busy}
        options={[{value:"random",label:"Случайно при каждой отправке"},{value:"daily",label:"Раз в сутки по порядку"}]}
        onChange={value => onMode(value === "daily" ? "daily" : "random")}/>
      <small>{mode === "daily"
        ? "В 00:00 по Новосибирску (UTC+7) выбирается следующий баннер. После последнего снова первый."
        : "Следующая отправка получит другой баннер."}</small>
    </>}
    {active && !banners.length && <Banner tone="warning">
      После сохранения рассылка остановится и перейдёт в черновики.
    </Banner>}
  </div>;
}
