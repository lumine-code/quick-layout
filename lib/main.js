const { CompositeDisposable, Disposable } = require("lumine");

const FULL_SCREEN_FOCUS_ACTION = {
  label: "Focus Pane",
  command: "quick-layout:toggle-pane-focus",
  commandTarget: "context",
  keyBindingCommand: "pane:toggle-focus",
};

module.exports = {
  provideBackgroundTips() {
    return {
      packageName: "quick-layout",
      tips: [
        "You can rearrange your panes into two columns with {{ 'quick-layout:two-columns' | keystroke }}",
      ],
    };
  },

  subscriptions: null,
  titleBars: null,
  titleBar: null,

  activate() {
    this.titleBars = new Map();
    this.titleBar = null;
    this.paneFocusProviders = new Map();
    this.subscriptions = new CompositeDisposable(
      lumine.commands.add("lumine-workspace", {
        "quick-layout:toggle-left-dock": {
          description: "Show or hide the dock on the left.",
          didDispatch: () => lumine.workspace.getLeftDock().toggle(),
        },
        "quick-layout:toggle-right-dock": {
          description: "Show or hide the dock on the right.",
          didDispatch: () => lumine.workspace.getRightDock().toggle(),
        },
        "quick-layout:toggle-bottom-dock": {
          description: "Show or hide the dock along the bottom.",
          didDispatch: () => lumine.workspace.getBottomDock().toggle(),
        },
        "quick-layout:one-pane": {
          description: "Collapse every split back into a single pane.",
          didDispatch: (e) => applyLayout(e, { columns: 1 }),
        },
        "quick-layout:two-columns": {
          description: "Arrange the panes as two columns.",
          didDispatch: (e) => applyLayout(e, { columns: 2 }),
        },
        "quick-layout:three-columns": {
          description: "Arrange the panes as three columns.",
          didDispatch: (e) => applyLayout(e, { columns: 3 }),
        },
        "quick-layout:four-columns": {
          description: "Arrange the panes as four columns.",
          didDispatch: (e) => applyLayout(e, { columns: 4 }),
        },
        "quick-layout:two-rows": {
          description: "Arrange the panes as two rows.",
          didDispatch: (e) => applyLayout(e, { rows: 2 }),
        },
        "quick-layout:three-rows": {
          description: "Arrange the panes as three rows.",
          didDispatch: (e) => applyLayout(e, { rows: 3 }),
        },
        "quick-layout:grid-2x2": {
          description: "Arrange the panes as a two-by-two grid.",
          didDispatch: (e) => applyLayout(e, { columns: 2, rows: 2 }),
        },
        "quick-layout:grid-3x3": {
          description: "Arrange the panes as a three-by-three grid.",
          didDispatch: (e) => applyLayout(e, { columns: 3, rows: 3 }),
        },
        "quick-layout:redistribute": {
          description: "Give every pane an equal share of the space.",
          didDispatch: (e) => applyLayout(e, { redistribute: true }),
        },
        "quick-layout:sequentize": {
          description: "Spread the open tabs one to a pane, in order.",
          didDispatch: (e) => applyLayout(e, { sequentize: true }),
        },
      }),
      lumine.commands.add("button.quick-layout-full-screen", {
        [FULL_SCREEN_FOCUS_ACTION.command]: {
          description: "Toggle focus mode for the active pane in this window.",
          isAvailable: ({ context }) =>
            this.getPaneFocusProvider()?.canToggle(context?.window) === true,
          didDispatch: ({ context }) => this.getPaneFocusProvider()?.toggle(context?.window),
        },
      }),
      lumine.config.observe("quick-layout.showDockButtons", (value) => {
        for (const connection of this.titleBars.values()) {
          if (value) this.addDockButtons(connection);
          else this.removeDockButtons(connection);
        }
      }),
      lumine.config.observe("quick-layout.showLayoutButtons", (value) => {
        for (const connection of this.titleBars.values()) {
          if (value) this.addLayoutButtons(connection);
          else this.removeLayoutButtons(connection);
        }
      }),
      lumine.config.observe("quick-layout.showFullScreenButton", (value) => {
        for (const connection of this.titleBars.values()) {
          if (value) this.addFullScreenButton(connection);
          else this.removeFullScreenButton(connection);
        }
      }),
    );
  },

  deactivate() {
    for (const connection of this.titleBars?.values() ?? []) this.releaseTitleBar(connection);
    this.subscriptions?.dispose();
    this.titleBar = null;
  },

  addDockButtons(connection = this.titleBars.get(this.titleBar)) {
    if (!connection || !connection.context.window.isMain() || connection.dockTiles) return;
    connection.dockButtonSubscriptions = new CompositeDisposable();
    connection.dockTiles = [];
    const docks = [
      lumine.workspace.getLeftDock(),
      lumine.workspace.getBottomDock(),
      lumine.workspace.getRightDock(),
    ];
    DOCK_BUTTONS.forEach(({ icon, iconOpen, command, title }, i) => {
      const dock = docks[i];
      const btn = createButton(
        connection.context.window,
        icon,
        command,
        connection.dockButtonSubscriptions,
      );
      btn.classList.add("quick-layout", "quick-layout-toggle");
      const updateIcon = (visible) => {
        btn.innerHTML = visible ? iconOpen : icon;
        btn.firstElementChild.setAttribute("aria-hidden", "true");
        btn.setAttribute("aria-pressed", String(visible));
      };
      updateIcon(dock.isVisible());
      connection.dockButtonSubscriptions.add(dock.onDidChangeVisible(updateIcon));
      connection.dockButtonSubscriptions.add(
        lumine.tooltips.add(btn, {
          html: false,
          keyBindingCommand: command,
          keyBindingTarget: connection.context.window.getElement(),
          title: () => `${title()}. Toggle this dock.`,
        }),
      );
      connection.dockTiles.push(connection.titleBar.addItem({ item: btn, priority: 10 + i }));
    });
  },

  removeDockButtons(connection = this.titleBars.get(this.titleBar)) {
    if (!connection) return;
    connection.dockButtonSubscriptions?.dispose();
    connection.dockButtonSubscriptions = null;
    connection.dockTiles?.forEach((tile) => tile.destroy());
    connection.dockTiles = null;
  },

  addLayoutButtons(connection = this.titleBars.get(this.titleBar)) {
    if (!connection || connection.layoutTiles) return;
    connection.layoutButtonSubscriptions = new CompositeDisposable();
    connection.layoutTiles = [];
    LAYOUT_BUTTONS.forEach(({ icon, command, title }, i) => {
      const btn = createButton(
        connection.context.window,
        icon,
        command,
        connection.layoutButtonSubscriptions,
      );
      btn.classList.add("quick-layout", "quick-layout-layout");
      connection.layoutButtonSubscriptions.add(
        lumine.tooltips.add(btn, {
          html: false,
          keyBindingCommand: command,
          keyBindingTarget: connection.context.window.getElement(),
          title: () => {
            const count = connection.context.window.getEditorContainer().getPanes().length;
            return `${count} pane${count === 1 ? "" : "s"}. Apply ${title.toLowerCase()} layout.`;
          },
        }),
      );
      connection.layoutTiles.push(connection.titleBar.addItem({ item: btn, priority: 20 + i }));
    });
  },

  removeLayoutButtons(connection = this.titleBars.get(this.titleBar)) {
    if (!connection) return;
    connection.layoutButtonSubscriptions?.dispose();
    connection.layoutButtonSubscriptions = null;
    connection.layoutTiles?.forEach((tile) => tile.destroy());
    connection.layoutTiles = null;
  },

  addFullScreenButton(connection) {
    if (!connection || connection.fullScreenTile) return;
    connection.fullScreenSubscriptions = new CompositeDisposable();
    const window = connection.context.window;
    const command = "window:toggle-full-screen";
    const btn = createButton(
      window,
      ICONS.fullscreen,
      command,
      connection.fullScreenSubscriptions,
      FULL_SCREEN_FOCUS_ACTION,
    );
    btn.classList.add("quick-layout", "quick-layout-full-screen");
    connection.fullScreenSubscriptions.add(
      lumine.tooltips.add(btn, {
        html: false,
        keyBindingCommand: command,
        keyBindingTarget: window.getElement(),
        title: "Toggle full screen for this window.",
      }),
    );
    connection.fullScreenTile = connection.titleBar.addItem({ item: btn, priority: 30 });
  },

  removeFullScreenButton(connection) {
    if (!connection) return;
    connection.fullScreenSubscriptions?.dispose();
    connection.fullScreenSubscriptions = null;
    connection.fullScreenTile?.destroy();
    connection.fullScreenTile = null;
  },

  releaseTitleBar(connection) {
    if (this.titleBars.get(connection.titleBar) !== connection) return;
    this.removeDockButtons(connection);
    this.removeLayoutButtons(connection);
    this.removeFullScreenButton(connection);
    this.titleBars.delete(connection.titleBar);
    if (this.titleBar === connection.titleBar) {
      this.titleBar = [...this.titleBars.keys()].at(-1) ?? null;
    }
  },

  getPaneFocusProvider() {
    return this.paneFocusProviders.values().next().value;
  },

  consumePaneFocus(provider) {
    const providers = this.paneFocusProviders;
    const edge = Symbol();
    providers.set(edge, provider);
    lumine.commands.invalidateAvailability();
    return new Disposable(() => {
      providers.delete(edge);
      lumine.commands.invalidateAvailability();
    });
  },

  consumeTitleBar(service) {
    return service.observeWindows(
      (scopedTitleBar, context) => this.consumeWindowTitleBar(scopedTitleBar, context),
      { windows: "all" },
    );
  },

  consumeWindowTitleBar(titleBar, context) {
    if (!titleBar) return;
    let connection = this.titleBars.get(titleBar);
    if (!connection) {
      connection = { titleBar, context, references: 0 };
      this.titleBars.set(titleBar, connection);
    }
    connection.references++;
    this.titleBar = titleBar;
    if (lumine.config.get("quick-layout.showDockButtons")) {
      this.addDockButtons(connection);
    }
    if (lumine.config.get("quick-layout.showLayoutButtons")) {
      this.addLayoutButtons(connection);
    }
    if (lumine.config.get("quick-layout.showFullScreenButton")) {
      this.addFullScreenButton(connection);
    }
    return new Disposable(() => {
      if (this.titleBars.get(titleBar) !== connection) return;
      if (--connection.references === 0) this.releaseTitleBar(connection);
    });
  },
};

function editorContainer(event) {
  const window =
    event?.context?.window ??
    lumine.workspace.getFocusedWindow() ??
    lumine.workspace.getMainWindow();
  return window.getEditorContainer();
}

// Publish one active item for the whole command. Splitting a grid must not
// temporarily activate every empty cell and then leave the last one focused.
function applyLayout(event, options) {
  const container = editorContainer(event);
  const pane = container.getActivePane();
  if (!pane || !container.hasPane(pane)) return;
  const active = pane.getActiveItem();
  try {
    pane.transactActiveState(() => {
      if (options.rows || options.columns) arrangePanes(container, options);
      const distribution = options.rows || options.columns ? event.detail : options;
      if (distribution?.redistribute || distribution?.sequentize) {
        distribute(container, !distribution.redistribute);
      }
      if (!active) return;
      const owner = lumine.workspace.paneForItem(active);
      if (
        container.hasPane(owner) &&
        (owner !== container.getActivePane() || owner.getActiveItem() !== active)
      ) {
        owner.activateItem(active, { activatePane: true });
      }
    });
  } catch (error) {
    lumine.notifications.addWarning("Unable to apply the selected pane layout.", {
      detail: error.message || String(error),
    });
  }
}

// Move each tab at most once when collapsing a nested layout. Keep the
// active pane itself, including its focused control and pending selection.
function mergePanes(panes, active) {
  const destination = panes.includes(active) ? active : panes[0];
  const contents = panes.map((pane) => pane.getItems());
  let index = 0;
  for (const [i, pane] of panes.entries()) {
    if (pane === destination) {
      index += contents[i].length;
      continue;
    }
    for (const item of contents[i]) {
      if (lumine.workspace.paneForItem(item) !== pane) {
        throw new Error("A tab changed panes during the layout.");
      }
      pane.moveItemToPane(item, destination, index++);
    }
    if (pane.isDestroyed()) continue;
    // A move observer can open a new item in the pane before the move returns.
    if (pane.itemAtIndex(0)) throw new Error("The source pane changed during the layout.");
    pane.destroy();
  }
}

function arrangePanes(container, { columns = 1, rows = 1 }) {
  const panes = container.getPanes();
  const root = container.getRoot();
  const grid = rows > 1 && columns > 1;
  if (grid && panes.length === rows * columns && root.getOrientation?.() === "vertical") {
    const children = root.getChildren();
    if (
      children.length === rows &&
      children.every(
        (row) => row.getOrientation?.() === "horizontal" && row.getChildren().length === columns,
      )
    )
      return;
  }

  // Build grids row first. Keep an existing strip with the right orientation.
  const horizontal = rows === 1;
  const count = horizontal ? columns : rows;
  const compatible =
    root.getOrientation?.() === (horizontal ? "horizontal" : "vertical") &&
    panes.every((pane) => pane.getParent() === root);
  const keep = compatible ? count : 1;
  if (panes.length > keep) mergePanes(panes.slice(keep - 1), container.getActivePane());
  const strip = container.getPanes();
  while (strip.length < count) {
    const last = strip.at(-1);
    strip.push(
      horizontal ? last.splitRight({ activate: false }) : last.splitDown({ activate: false }),
    );
  }
  if (grid) {
    for (let row of strip) {
      for (let column = 1; column < columns; column++) {
        row = row.splitRight({ activate: false });
      }
    }
  }
}

function distribute(container, overflowInFirst) {
  const panes = container.getPanes();
  if (panes.length < 2) return;
  const items = panes.flatMap((pane) => pane.getItems());
  if (items.length < 2) return;
  const base = Math.floor(items.length / panes.length);
  const extra = items.length % panes.length;
  let index = 0;
  for (const [i, pane] of panes.entries()) {
    let count = base + (i < extra ? 1 : 0);
    if (overflowInFirst) count = i === 0 ? Math.max(1, items.length - panes.length + 1) : 1;
    for (let j = 0; j < count && index < items.length; j++) {
      const item = items[index++];
      const from = lumine.workspace.paneForItem(item);
      if (from === pane) continue;
      if (!container.hasPane(from) || !container.hasPane(pane)) {
        throw new Error("A pane changed during the layout.");
      }
      // An earlier move can empty a later destination. Keep the split and
      // insert before the tabs that will stay there, in their original order.
      from.moveItemToPane(item, pane, j, { preserveSourcePane: true });
    }
  }
}

const ICONS = {
  left: '<svg width="14" height="14" viewBox="0 0 14 14"><rect x="0.5" y="0.5" width="13" height="13" rx="1" fill="none" stroke="currentColor" stroke-width="1"/><path d="M5 0.5v13" stroke="currentColor" stroke-width="1"/></svg>',
  leftOpen:
    '<svg width="14" height="14" viewBox="0 0 14 14"><rect x="0.5" y="0.5" width="13" height="13" rx="1" fill="none" stroke="currentColor" stroke-width="1"/><path d="M5 0.5v13" stroke="currentColor" stroke-width="1"/><path d="M1.5 0.5H5V13.5H1.5A1 1 0 0 1 0.5 12.5V1.5A1 1 0 0 1 1.5 0.5Z" fill="currentColor"/></svg>',
  bottom:
    '<svg width="14" height="14" viewBox="0 0 14 14"><rect x="0.5" y="0.5" width="13" height="13" rx="1" fill="none" stroke="currentColor" stroke-width="1"/><path d="M0.5 9h13" stroke="currentColor" stroke-width="1"/></svg>',
  bottomOpen:
    '<svg width="14" height="14" viewBox="0 0 14 14"><rect x="0.5" y="0.5" width="13" height="13" rx="1" fill="none" stroke="currentColor" stroke-width="1"/><path d="M0.5 9h13" stroke="currentColor" stroke-width="1"/><path d="M0.5 9H13.5V12.5A1 1 0 0 1 12.5 13.5H1.5A1 1 0 0 1 0.5 12.5V9Z" fill="currentColor"/></svg>',
  right:
    '<svg width="14" height="14" viewBox="0 0 14 14"><rect x="0.5" y="0.5" width="13" height="13" rx="1" fill="none" stroke="currentColor" stroke-width="1"/><path d="M9 0.5v13" stroke="currentColor" stroke-width="1"/></svg>',
  rightOpen:
    '<svg width="14" height="14" viewBox="0 0 14 14"><rect x="0.5" y="0.5" width="13" height="13" rx="1" fill="none" stroke="currentColor" stroke-width="1"/><path d="M9 0.5v13" stroke="currentColor" stroke-width="1"/><path d="M9 0.5H12.5A1 1 0 0 1 13.5 1.5V12.5A1 1 0 0 1 12.5 13.5H9V0.5Z" fill="currentColor"/></svg>',
  onepane:
    '<svg width="14" height="14" viewBox="0 0 14 14"><rect x="0.5" y="0.5" width="13" height="13" rx="1" fill="none" stroke="currentColor" stroke-width="1"/></svg>',
  twocols:
    '<svg width="14" height="14" viewBox="0 0 14 14"><rect x="0.5" y="0.5" width="13" height="13" rx="1" fill="none" stroke="currentColor" stroke-width="1"/><path d="M7 0.5v13" stroke="currentColor" stroke-width="1"/></svg>',
  threecols:
    '<svg width="14" height="14" viewBox="0 0 14 14"><rect x="0.5" y="0.5" width="13" height="13" rx="1" fill="none" stroke="currentColor" stroke-width="1"/><path d="M5 0.5v13M9 0.5v13" stroke="currentColor" stroke-width="1"/></svg>',
  fourcols:
    '<svg width="14" height="14" viewBox="0 0 14 14"><rect x="0.5" y="0.5" width="13" height="13" rx="1" fill="none" stroke="currentColor" stroke-width="1"/><path d="M3.5 0.5v13M7 0.5v13M10.5 0.5v13" stroke="currentColor" stroke-width="1"/></svg>',
  grid2:
    '<svg width="14" height="14" viewBox="0 0 14 14"><rect x="0.5" y="0.5" width="13" height="13" rx="1" fill="none" stroke="currentColor" stroke-width="1"/><path d="M7 0.5v13M0.5 7h13" stroke="currentColor" stroke-width="1"/></svg>',
  grid3:
    '<svg width="14" height="14" viewBox="0 0 14 14"><rect x="0.5" y="0.5" width="13" height="13" rx="1" fill="none" stroke="currentColor" stroke-width="1"/><path d="M5 0.5v13M9 0.5v13M0.5 5h13M0.5 9h13" stroke="currentColor" stroke-width="1"/></svg>',
  fullscreen:
    '<svg width="14" height="14" viewBox="0 0 14 14"><path d="M5 1H1v4m8-4h4v4M1 9v4h4m8-4v4H9" fill="none" stroke="currentColor" stroke-width="1"/></svg>',
};

function createButton(window, icon, command, subscriptions, altAction) {
  const btn = window.getDocument().createElement("button");
  btn.type = "button";
  btn.classList.add("native-key-bindings");
  btn.id = command.replace(":", "-");
  btn.setAttribute("data-context-menu-boundary", "");
  btn.innerHTML = icon;
  btn.firstElementChild.setAttribute("aria-hidden", "true");
  const layout = LAYOUT_BUTTONS.some((button) => button.command === command);
  const dispatch = (detail) =>
    detail === undefined
      ? lumine.commands.dispatch(window.getElement(), command)
      : lumine.commands.dispatch(window.getElement(), command, detail);
  const onClick = (e) => {
    if (e.button !== 0 || (process.platform === "darwin" && e.ctrlKey)) return;
    if (e.altKey && altAction) {
      lumine.commands.dispatch(btn, altAction.command);
      return;
    }
    dispatch(layout && e.altKey ? { redistribute: true } : undefined);
  };
  const onAuxClick = (e) => {
    if (e.button !== 1) return;
    e.preventDefault();
    dispatch(layout ? { sequentize: true } : undefined);
  };
  const label = command
    .split(":")[1]
    .split("-")
    .map((word) => word[0].toUpperCase() + word.slice(1))
    .join(" ");
  btn.setAttribute("aria-label", label);
  const belongsToTile = (event) => btn.contains(event.target);
  const actions = layout
    ? [
        { label: `Apply ${label}`, command },
        {
          label: "Apply and Distribute Items Evenly",
          command,
          commandDetail: { redistribute: true },
        },
        {
          label: "Apply and Keep Overflow in First Pane",
          command,
          commandDetail: { sequentize: true },
        },
      ]
    : [
        {
          label: label.replace(/^Toggle /, ""),
          command,
        },
      ];
  if (altAction) actions.push(altAction);
  subscriptions.add(
    lumine.contextMenu.add({
      [`button#${btn.id}`]: {
        commandTarget: "focus",
        items: [
          { type: "separator" },
          ...actions.map((action) => ({ ...action, shouldDisplay: belongsToTile })),
          { type: "separator" },
        ],
      },
    }),
  );
  btn.addEventListener("click", onClick);
  btn.addEventListener("auxclick", onAuxClick);
  const preserveFocus = (event) => {
    if (event.button === 0) event.preventDefault();
  };
  btn.addEventListener("mousedown", preserveFocus);
  subscriptions.add(
    new Disposable(() => {
      btn.removeEventListener("click", onClick);
      btn.removeEventListener("auxclick", onAuxClick);
      btn.removeEventListener("mousedown", preserveFocus);
    }),
  );
  return btn;
}

const DOCK_BUTTONS = [
  {
    icon: ICONS.left,
    iconOpen: ICONS.leftOpen,
    command: "quick-layout:toggle-left-dock",
    title: () => `Left dock is ${lumine.workspace.getLeftDock().isVisible() ? "open" : "closed"}`,
  },
  {
    icon: ICONS.bottom,
    iconOpen: ICONS.bottomOpen,
    command: "quick-layout:toggle-bottom-dock",
    title: () =>
      `Bottom dock is ${lumine.workspace.getBottomDock().isVisible() ? "open" : "closed"}`,
  },
  {
    icon: ICONS.right,
    iconOpen: ICONS.rightOpen,
    command: "quick-layout:toggle-right-dock",
    title: () => `Right dock is ${lumine.workspace.getRightDock().isVisible() ? "open" : "closed"}`,
  },
];

const LAYOUT_BUTTONS = [
  { icon: ICONS.onepane, command: "quick-layout:one-pane", title: "One pane" },
  { icon: ICONS.twocols, command: "quick-layout:two-columns", title: "Two columns" },
  { icon: ICONS.threecols, command: "quick-layout:three-columns", title: "Three columns" },
  { icon: ICONS.fourcols, command: "quick-layout:four-columns", title: "Four columns" },
  { icon: ICONS.grid2, command: "quick-layout:grid-2x2", title: "2×2 grid" },
  { icon: ICONS.grid3, command: "quick-layout:grid-3x3", title: "3×3 grid" },
];
