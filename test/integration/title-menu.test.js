const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
const { isDeepStrictEqual } = require("node:util");
describe("Quick Layout title tile menus", () => {
  let main, window, tooltips;
  beforeEach(async (t) => {
    globalThis.attachToDOM(lumine.workspace.getElement());
    lumine.workspace.getElement().focus();
    tooltips = t.mock.method(lumine.tooltips, "add");
    await lumine.packages.activatePackage("title-bar");
    main = (await lumine.packages.activatePackage("quick-layout")).mainModule;
    window = lumine.workspace.getMainWindow();
  });
  afterEach(async () => {
    await lumine.packages.deactivatePackage("quick-layout");
    await lumine.workspace.discardEditorWindows();
  });
  const menu = (tile) => lumine.contextMenu.templateForElement(tile);
  it("lists all layout variants and leaves right click inert", (t) => {
    const tile = window.getElement().querySelector("#quick-layout-two-columns");
    const actions = menu(tile).filter((item) => item.command);

    assert.deepEqual(
      actions.map((item) => item.commandDetail),
      [undefined, { redistribute: true }, { sequentize: true }],
    );
    const dispatch = t.mock.method(lumine.commands, "dispatch", () => {});
    tile.remove();
    tile.dispatchEvent(new MouseEvent("mousedown", { button: 2, bubbles: true }));
    const event = new MouseEvent("contextmenu", { button: 2, bubbles: true, cancelable: true });
    tile.dispatchEvent(event);
    assert.equal(event.defaultPrevented, false);
    assert.equal(dispatch.mock.callCount(), 0);
    tile.dispatchEvent(new MouseEvent("click", { button: 0, altKey: true }));
    assert.ok(
      dispatch.mock.calls.some((call) =>
        isDeepStrictEqual(call.arguments, [
          window.getElement(),
          "quick-layout:two-columns",
          {
            redistribute: true,
          },
        ]),
      ),
    );
    tile.dispatchEvent(new MouseEvent("auxclick", { button: 1 }));
    assert.ok(
      dispatch.mock.calls.some((call) =>
        isDeepStrictEqual(call.arguments, [
          window.getElement(),
          "quick-layout:two-columns",
          {
            sequentize: true,
          },
        ]),
      ),
    );
  });
  it("shows layout shortcuts only for the primary action", () => {
    const tiles = window.getElement().querySelectorAll(".quick-layout-layout");
    assert.equal(tiles.length, 6);
    for (const tile of tiles) {
      const actions = menu(tile).filter((item) => item.command);
      assert.equal(actions[1].keyBindingLabel, undefined);
      assert.equal(actions[2].keyBindingLabel, undefined);
      const popup = lumine.contextMenu.show(tile, actions);
      try {
        const labels = [...popup.element.querySelectorAll(".menu-item-keystroke")].map(
          (element) => element.textContent,
        );
        assert.deepEqual(labels.slice(1), ["", ""]);
        if (tile.id === "quick-layout-two-columns") {
          assert.equal(labels[0], process.platform === "darwin" ? "⌘numpad5" : "Ctrl+Numpad5");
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
    assert.equal(menu(tile).find((item) => item.command).checked, undefined);
    dock.show();
    const actions = menu(tile);
    const action = actions.find((item) => item.command);
    assert.equal(action.checked, undefined);
    assert.notEqual(action.type, "checkbox");
    assert.notEqual(action.type, "radio");
    const popup = lumine.contextMenu.show(tile, actions);
    try {
      const row = popup.element.querySelector(".menu-item");
      assert.equal(row.getAttribute("role"), "menuitem");
      assert.equal(row.hasAttribute("aria-checked"), false);
    } finally {
      popup.close();
    }
    const options = tooltips.mock.calls.find((call) => call.arguments[0] === tile).arguments[1];
    assert.equal(options.keyBindingCommand, "quick-layout:toggle-left-dock");
    assert.equal(options.keyBindingTarget, window.getElement());
    assert.equal(options.html, false);
    assert.equal(options.keyBindingExtra, undefined);
    assert.equal(options.title(), "Left dock is open. Toggle this dock.");
  });
  it("dispatches a menu layout to its own window and preserves the tile's no-drag region", async () => {
    const extra = await lumine.workspace.openEditorWindow({ show: false });
    const tile = extra.getElement().querySelector("#quick-layout-grid-2x2");
    const action = menu(tile).find((item) => item.commandDetail?.redistribute);
    assert.equal(getComputedStyle(tile).getPropertyValue("-webkit-app-region"), "no-drag");
    await lumine.commands.dispatch(tile, action.command, action.commandDetail);
    for (let i = 0; i < 20; i++) await Promise.resolve();
    assert.equal(extra.getEditorContainer().getPanes().length, 4);
    assert.equal(window.getEditorContainer().getPanes().length, 1);
    assert.equal(tile.getAttribute("data-context-menu-boundary"), "");
  });
  it("toggles full screen or pane focus in the window that owns the tile", async (t) => {
    const extra = await lumine.workspace.openEditorWindow({ show: false });
    const tile = extra.getElement().querySelector(".quick-layout-full-screen");
    const [fullScreen, focusPane] = menu(tile).filter((item) => item.command);
    assert.equal(fullScreen.label, "Full Screen");
    assert.equal(fullScreen.command, "window:toggle-full-screen");
    assert.equal(fullScreen.commandDetail, undefined);
    assert.equal(focusPane.label, "Focus Pane");
    assert.equal(focusPane.commandTarget, "context");
    const dispatchCommand = lumine.commands.dispatch.bind(lumine.commands);
    const toggleFullScreen = t.mock.fn();
    const dispatch = t.mock.method(lumine.commands, "dispatch", (target, command, ...args) =>
      command === fullScreen.command
        ? toggleFullScreen(target)
        : dispatchCommand(target, command, ...args),
    );
    const altClick = () => tile.dispatchEvent(new MouseEvent("click", { button: 0, altKey: true }));
    tile.click();
    tile.dispatchEvent(new MouseEvent("auxclick", { button: 1 }));
    assert.deepEqual(
      toggleFullScreen.mock.calls.map((call) => call.arguments),
      [[extra.getElement()], [extra.getElement()]],
    );
    toggleFullScreen.mock.resetCalls();
    assert.equal(lumine.commands.canDispatch(tile, focusPane.command), false);
    altClick();
    assert.equal(toggleFullScreen.mock.callCount(), 0);

    await lumine.packages.activatePackage("pane-focus");
    try {
      assert.equal(lumine.commands.canDispatch(tile, focusPane.command), true);
      const extraPane = extra.getEditorContainer().getActivePane().getElement();
      const mainCenter = window.getEditorContainer().getElement();
      altClick();
      assert.ok(
        dispatch.mock.calls.some((call) =>
          isDeepStrictEqual(call.arguments, [extra.getElement(), "pane:toggle-focus"]),
        ),
      );
      assert.equal(extraPane.classList.contains("pane-focus-pane"), true);
      assert.equal(mainCenter.classList.contains("pane-focus"), false);
      assert.equal(toggleFullScreen.mock.callCount(), 0);
      lumine.commands.dispatch(tile, focusPane.command);
      await waitForFrames(() => !extraPane.classList.contains("pane-focus-pane"), {
        description: "the tile's menu action restores the detached pane",
      });
    } finally {
      await lumine.packages.deactivatePackage("pane-focus");
    }
    assert.equal(lumine.commands.canDispatch(tile, focusPane.command), false);
    assert.equal(getComputedStyle(tile).getPropertyValue("-webkit-app-region"), "no-drag");
    const options = tooltips.mock.calls.find((call) => call.arguments[0] === tile).arguments[1];
    assert.equal(options.keyBindingCommand, "window:toggle-full-screen");
    assert.equal(options.keyBindingTarget, extra.getElement());
  });
  it("disposes menu definitions and detached button handlers with the service edge", (t) => {
    const connection = main.titleBars.values().next().value;
    const tile = window.getElement().querySelector("#quick-layout-two-columns");
    main.releaseTitleBar(connection);
    assert.deepEqual(menu(tile), []);
    const dispatch = t.mock.method(lumine.commands, "dispatch", () => {});
    tile.click();
    tile.dispatchEvent(new MouseEvent("auxclick", { button: 1 }));
    assert.equal(dispatch.mock.callCount(), 0);
  });
});
