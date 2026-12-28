import type { ReactNode } from "react";
import { Button, ConfirmDialog, Icon, Progress, StatCard, StatusPill, SummaryCard,
  type ProgressProps, type StatCardProps, type StatusTone, type SummaryCardProps } from "../../ui/index.ts";

type ControlProps = {
  title: string;
  action: "pause" | "resume" | "start";
  loading?: boolean;
  disabled?: boolean;
  onClick: () => void;
};

type StartProps = {
  title: string;
  recipient: ReactNode;
  schedule: string;
  children?: ReactNode;
  onConfirm: () => Promise<boolean>;
  onCancel: () => void;
};

export function PublicationStartDialog({title, recipient, schedule, children, onConfirm, onCancel}:StartProps) {
  return <ConfirmDialog title={title} confirmLabel="Запустить" confirmVariant="success"
    onConfirm={onConfirm} onCancel={onCancel}>
    <p>{recipient}</p>
    <p>Расписание — {schedule} по Новосибирску.</p>
    {children}
  </ConfirmDialog>;
}

export function PublicationControl({title, action, loading, disabled, onClick}:ControlProps) {
  const label = action==="pause" ? "Приостановить" : action==="resume" ? "Продолжить" : "Запустить";
  return <Button variant={action==="pause"?"secondary":"success"}
    icon={<Icon name={action==="pause"?"pause":"play"}/>} loading={loading} disabled={disabled}
    aria-label={label+" · "+title} onClick={onClick}>{label}</Button>;
}

type Props = Pick<SummaryCardProps,"subtitle"|"image"|"initial"|"metrics"|"detail"> & {
  title: string;
  status: string;
  tone: StatusTone;
  progress?: ProgressProps;
  timer?: Pick<StatCardProps,"label"|"value"|"note">;
  control?: ReactNode;
  children?: ReactNode;
};

export function PublicationCard({title,status,tone,progress,timer,control,children,...props}:Props) {
  return <SummaryCard {...props} title={title} status={<StatusPill tone={tone}>{status}</StatusPill>} actions={control}>
    {progress && <Progress {...progress}/>}
    {timer && <StatCard tone="soft" {...timer}/>}
    {children}
  </SummaryCard>;
}
