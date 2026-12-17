// One button of a row's or a toolbar's group of icon buttons.
import type { ShHeaderAction } from "@shelveslabs/ui";
import type { ReactNode } from "react";

export const iconAction = (
  id: string,
  icon: ReactNode,
  label: string,
  onActivate: () => void,
  more: Partial<ShHeaderAction> = {},
): ShHeaderAction => ({ id, icon, label, onActivate, ...more });
