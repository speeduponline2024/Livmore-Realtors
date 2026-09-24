import React from 'react';
import { cn } from "@/lib/utils";

export function StatCard({
  label,
  value,
  hint,
  tone = "default",
}: {
  label: string;
  value: string | number;
  hint?: string;
  tone?: "default" | "primary" | "violet" | "muted";
}) {
  return (
    <article className="glass-panel min-w-0 rounded-2xl p-4 transition-all hover:border-primary/40">
      <p className="min-h-8 text-xs leading-4 text-muted-foreground">{label}</p>
      <p
        className={cn(
          "mt-2 text-3xl font-semibold tabular-nums text-foreground",
          tone === "primary" && "text-primary",
          tone === "violet" && "text-violet",
          tone === "muted" && "text-muted-foreground"
        )}
      >
        {value}
      </p>
      {hint && <p className="mt-1 text-[10px] text-muted-foreground">{hint}</p>}
    </article>
  );
}

export function tempClass(temperature: string) {
  if (temperature === "hot") return "bg-primary text-primary-foreground";
  if (temperature === "warm") return "bg-lime-pale text-lime-pale-foreground";
  return "border border-violet/60 text-violet";
}

export function Chip({
  children,
  tone = "neutral",
  className,
}: {
  children: React.ReactNode;
  tone?: "positive" | "neutral" | "negative";
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[10px] font-medium capitalize",
        tone === "positive" && "bg-primary/20 text-primary",
        tone === "neutral" && "border border-violet/50 text-violet",
        tone === "negative" && "border border-destructive/60 text-destructive",
        className
      )}
    >
      {children}
    </span>
  );
}

export function ScreenHeader({
  eyebrow,
  title,
  subtitle,
  right,
}: {
  eyebrow: string;
  title: string;
  subtitle: string;
  right?: React.ReactNode;
}) {
  return (
    <div className="ambient-glow enter-fade mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <p className="text-xs uppercase tracking-[0.2em] text-primary font-medium">{eyebrow}</p>
        <h1 className="mt-2 text-3xl font-semibold md:text-4xl text-foreground tracking-tight">{title}</h1>
        <p className="mt-2 text-sm text-muted-foreground">{subtitle}</p>
      </div>
      {right}
    </div>
  );
}
