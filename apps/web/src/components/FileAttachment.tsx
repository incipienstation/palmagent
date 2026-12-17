import { Download, FileText } from "lucide-react";
import { Button } from "./ui/button";

export function formatFileSize(size: number) {
  if (size < 1024) return `${size} B`;
  if (size < 1024 ** 2) return `${(size / 1024).toFixed(1)} KiB`;
  if (size < 1024 ** 3) return `${(size / 1024 ** 2).toFixed(1)} MiB`;
  return `${(size / 1024 ** 3).toFixed(1)} GiB`;
}

export function FileAttachment({ name, size, href }: { name: string; size?: number; href?: string }) {
  const content = <><FileText aria-hidden data-icon="inline-start" className="shrink-0" />
    <span className="flex min-w-0 flex-col text-left">
      <span className="truncate" title={name}>{name}</span>
      {size !== undefined && <span className="text-xs text-muted-foreground">{formatFileSize(size)}</span>}
    </span>
  </>;
  return href ? <Button asChild variant="outline" className="h-auto max-w-full py-2">
    <a href={href} download={name} aria-label={`Download ${name}`}>{content}<Download data-icon="inline-end" /></a>
  </Button> : <span className="inline-flex h-16 min-w-0 max-w-[min(15rem,100%)] items-center gap-2 rounded-xl border border-input px-3 text-sm">{content}</span>;
}
