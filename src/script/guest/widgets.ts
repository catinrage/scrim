/** Declarative, player-private widgets. Commands use the same authenticated path as chat commands. */
export interface WidgetButton { readonly label: string; readonly command: string; readonly disabled?: boolean; }
export interface WidgetBar { readonly label: string; readonly value: number; readonly max: number; }
export interface PanelSpec {
  readonly title: string;
  /** Top: a compact, non-interactive match HUD (no buttons); right: the ordinary widget rail. */
  readonly anchor?: "right" | "top";
  readonly text?: readonly string[];
  readonly bars?: readonly WidgetBar[];
  readonly buttons?: readonly WidgetButton[];
}
export interface MenuSpec { readonly title: string; readonly text?: readonly string[]; readonly options: readonly WidgetButton[]; }
export interface DialogSpec { readonly title: string; readonly message: string; readonly choices: readonly WidgetButton[]; }
