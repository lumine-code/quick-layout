describe("Quick Layout title tile menus", () => {
  let main, window, tooltips;
  beforeEach(async () => {
    jasmine.useRealClock();
    jasmine.attachToDOM(lumine.workspace.getElement());
    lumine.workspace.getElement().focus();
    tooltips = spyOn(lumine.tooltips, "add").and.callThrough();
    await lumine.packages.activatePackage("title-bar");
    main = (await lumine.packages.activatePackage("quick-layout")).mainModule;
    window = lumine.workspace.getMainWindow();
  });
  afterEach(async () => {
    await lumine.packages.deactivatePackage("quick-layout");
    await lumine.workspace.discardEditorWindows();
  });
  const menu = (tile) => lumine.contextMenu.templateForElement(tile);
  it("lists all layout variants and leaves right click inert", () => {
    const tile = window.getElement().querySelector("#quick-layout-two-columns");
    const actions = menu(tile).filter((item) => item.command);

    expect(actions.map((item) => item.commandDetail)).toEqual([
      undefined,
      { redistribute: true },
      { sequentize: true },
    ]);
    const dispatch = spyOn(lumine.commands, "dispatch");
    tile.remove();
    tile.dispatchEvent(new MouseEvent("mousedown", { button: 2, bubbles: true }));
    const event = new MouseEvent("contextmenu", { button: 2, bubbles: true, cancelable: true });
    tile.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
    expect(dispatch).not.toHaveBeenCalled();
    tile.dispatchEvent(new MouseEvent("click", { button: 0, altKey: true }));
    expect(dispatch).toHaveBeenCalledWith(window.getElement(), "quick-layout:two-columns", {
      redistribute: true,
    });
    tile.dispatchEvent(new MouseEvent("auxclick", { button: 1 }));
    expect(dispatch).toHaveBeenCalledWith(window.getElement(), "quick-layout:two-columns", {
      sequentize: true,
    });
  });
  it("shows layout shortcuts only for the primary action", () => {
    const tiles = window.getElement().querySelectorAll(".quick-layout-layout");
    expect(tiles.length).toBe(6);
    for (const tile of tiles) {
      const actions = menu(tile).filter((item) => item.command);
      expect(actions[1].keyBindingLabel).toBeUndefined();
      expect(actions[2].keyBindingLabel).toBeUndefined();
      const popup = lumine.contextMenu.show(tile, actions);
      try {
        const labels = [...popup.element.querySelectorAll(".menu-item-keystroke")].map(
          (element) => element.textContent,
        );
        expect(labels.slice(1)).toEqual(["", ""]);
        if (tile.id === "quick-layout-two-columns") {
          expect(labels[0]).toBe(process.platform === "darwin" ? "⌘numpad5" : "Ctrl+Numpad5");
        }
      } finally {
        popup.close();
      }
    }
  });
  it("keeps dock visibility actions plain and describes their current state in tooltips", () => {
    const tile = window.getElement().querySelector("#quick-layout-toggle-left-dock");
    const dock = lumine.workspace.getLeftDock();
    dock.hide();
    expect(menu(tile).find((item) => item.command).checked).toBeUndefined();
    dock.show();
    const actions = menu(tile);
    const action = actions.find((item) => item.command);
    expect(action.checked).toBeUndefined();
    expect(action.type).not.toBe("checkbox");
    expect(action.type).not.toBe("radio");
    const popup = lumine.contextMenu.show(tile, actions);
    try {
      const row = popup.element.querySelector(".menu-item");
      expect(row.getAttribute("role")).toBe("menuitem");
      expect(row.hasAttribute("aria-checked")).toBe(false);
    } finally {
      popup.close();
    }
    const options = tooltips.calls.all().find((call) => call.args[0] === tile).args[1];
    expect(options.keyBindingCommand).toBe("quick-layout:toggle-left-dock");
    expect(options.keyBindingTarget).toBe(window.getElement());
    expect(options.html).toBe(false);
    expect(options.keyBindingExtra).toBeUndefined();
    expect(options.title()).toBe("Left dock is open. Toggle this dock.");
  });
  it("dispatches a menu layout to its own window and preserves the tile's no-drag region", async () => {
    const extra = await lumine.workspace.openEditorWindow({ show: false });
    const tile = extra.getElement().querySelector("#quick-layout-grid-2x2");
    const action = menu(tile).find((item) => item.commandDetail?.redistribute);
    expect(getComputedStyle(tile).getPropertyValue("-webkit-app-region")).toBe("no-drag");
    await lumine.commands.dispatch(tile, action.command, action.commandDetail);
    for (let i = 0; i < 20; i++) await Promise.resolve();
    expect(extra.getEditorContainer().getPanes().length).toBe(4);
    expect(window.getEditorContainer().getPanes().length).toBe(1);
    expect(tile.getAttribute("data-context-menu-boundary")).toBe("");
  });
  it("toggles full screen or pane focus in the window that owns the tile", async () => {
    const extra = await lumine.workspace.openEditorWindow({ show: false });
    const tile = extra.getElement().querySelector(".quick-layout-full-screen");
    const [fullScreen, focusPane] = menu(tile).filter((item) => item.command);
    expect(fullScreen.label).toBe("Full Screen");
    expect(fullScreen.command).toBe("window:toggle-full-screen");
    expect(fullScreen.commandDetail).toBeUndefined();
    expect(focusPane.label).toBe("Focus Pane");
    expect(focusPane.commandTarget).toBe("context");
    const dispatchCommand = lumine.commands.dispatch.bind(lumine.commands);
    const toggleFullScreen = jasmine.createSpy("toggle full screen");
    const dispatch = spyOn(lumine.commands, "dispatch").and.callFake((target, command, ...args) =>
      command === fullScreen.command
        ? toggleFullScreen(target)
        : dispatchCommand(target, command, ...args),
    );
    const altClick = () => tile.dispatchEvent(new MouseEvent("click", { button: 0, altKey: true }));
    tile.click();
    tile.dispatchEvent(new MouseEvent("auxclick", { button: 1 }));
    expect(toggleFullScreen.calls.allArgs()).toEqual([[extra.getElement()], [extra.getElement()]]);
    toggleFullScreen.calls.reset();
    expect(lumine.commands.canDispatch(tile, focusPane.command)).toBeFalse();
    altClick();
    expect(toggleFullScreen).not.toHaveBeenCalled();

    await lumine.packages.activatePackage("pane-focus");
    try {
      expect(lumine.commands.canDispatch(tile, focusPane.command)).toBeTrue();
      const extraPane = extra.getEditorContainer().getActivePane().getElement();
      const mainCenter = window.getEditorContainer().getElement();
      altClick();
      expect(dispatch).toHaveBeenCalledWith(extra.getElement(), "pane:toggle-focus");
      expect(extraPane.classList.contains("pane-focus-pane")).toBeTrue();
      expect(mainCenter.classList.contains("pane-focus")).toBeFalse();
      expect(toggleFullScreen).not.toHaveBeenCalled();
      lumine.commands.dispatch(tile, focusPane.command);
      await waitForFrames(() => !extraPane.classList.contains("pane-focus-pane"), {
        description: "the tile's menu action restores the detached pane",
      });
    } finally {
      await lumine.packages.deactivatePackage("pane-focus");
    }
    expect(lumine.commands.canDispatch(tile, focusPane.command)).toBeFalse();
    expect(getComputedStyle(tile).getPropertyValue("-webkit-app-region")).toBe("no-drag");
    const options = tooltips.calls.all().find((call) => call.args[0] === tile).args[1];
    expect(options.keyBindingCommand).toBe("window:toggle-full-screen");
    expect(options.keyBindingTarget).toBe(extra.getElement());
  });
  it("disposes menu definitions and detached button handlers with the service edge", () => {
    const connection = main.titleBars.values().next().value;
    const tile = window.getElement().querySelector("#quick-layout-two-columns");
    main.releaseTitleBar(connection);
    expect(menu(tile)).toEqual([]);
    const dispatch = spyOn(lumine.commands, "dispatch");
    tile.click();
    tile.dispatchEvent(new MouseEvent("auxclick", { button: 1 }));
    expect(dispatch).not.toHaveBeenCalled();
  });
});
