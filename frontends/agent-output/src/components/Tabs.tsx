import type { HTMLAttributes, MouseEvent, ReactNode } from "react";

import { cx } from "../lib/cx";

export interface TabItem {
  id: string;
  label: string;
  href?: string;
  glyph?: ReactNode;
  shortcut?: string;
}

export interface TabsProps extends Omit<HTMLAttributes<HTMLElement>, "onSelect"> {
  items: readonly TabItem[];
  current: string;
  label: string;
  orientation?: "vertical" | "horizontal";
  onSelect?: (id: string) => void;
}

export function Tabs({
  items,
  current,
  label,
  orientation = "vertical",
  onSelect,
  className,
  ...rest
}: TabsProps) {
  return (
    <nav className={cx("tabs", `tabs-${orientation}`, className)} aria-label={label} {...rest}>
      {items.map((item) => {
        const active = item.id === current;
        const content = (
          <>
            {item.glyph ? (
              <span className="tab-glyph" aria-hidden="true">
                {item.glyph}
              </span>
            ) : null}
            <span className="tab-label">{item.label}</span>
            {item.shortcut ? (
              <span className="tab-shortcut" aria-hidden="true">
                {item.shortcut}
              </span>
            ) : null}
          </>
        );

        const accessibleLabel = item.shortcut
          ? `${item.label} (atajo ${item.shortcut})`
          : item.label;

        return item.href ? (
          <a
            key={item.id}
            className="tab"
            href={item.href}
            aria-label={accessibleLabel}
            aria-current={active ? "page" : undefined}
            onClick={() => onSelect?.(item.id)}
          >
            {content}
          </a>
        ) : (
          <button
            key={item.id}
            type="button"
            className="tab"
            aria-label={accessibleLabel}
            aria-current={active ? "page" : undefined}
            onClick={(event: MouseEvent<HTMLButtonElement>) => {
              event.preventDefault();
              onSelect?.(item.id);
            }}
          >
            {content}
          </button>
        );
      })}
    </nav>
  );
}
