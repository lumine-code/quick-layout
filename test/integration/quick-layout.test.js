const { describe, beforeEach, it } = require("node:test");
const assert = require("node:assert/strict");
describe("quick-layout", () => {
  let workspaceElement, mainModule;

  beforeEach(async () => {
    workspaceElement = lumine.views.getView(lumine.workspace);
    globalThis.attachToDOM(workspaceElement);
    mainModule = (await lumine.packages.activatePackage("quick-layout")).mainModule;
  });

  function dispatch(command, detail) {
    lumine.commands.dispatch(workspaceElement, command, detail);
  }

  // The layout commands run async pane surgery built purely on microtasks,
  // so flushing a handful of microtask turns settles them.
  async function settle() {
    for (let i = 0; i < 20; i++) {
      await Promise.resolve();
    }
  }

  function getPanes() {
    return lumine.workspace.getCenter().getPanes();
  }

  describe("dock toggles", () => {
    it("toggles the left dock", () => {
      assert.equal(lumine.workspace.getLeftDock().isVisible(), false);
      dispatch("quick-layout:toggle-left-dock");
      assert.equal(lumine.workspace.getLeftDock().isVisible(), true);
      dispatch("quick-layout:toggle-left-dock");
      assert.equal(lumine.workspace.getLeftDock().isVisible(), false);
    });

    it("toggles the bottom and right docks", () => {
      dispatch("quick-layout:toggle-bottom-dock");
      assert.equal(lumine.workspace.getBottomDock().isVisible(), true);
      dispatch("quick-layout:toggle-right-dock");
      assert.equal(lumine.workspace.getRightDock().isVisible(), true);
    });
  });

  describe("layout presets", () => {
    for (const [preset, paneCount, orientation] of [
      ["two-columns", 2, "horizontal"],
      ["three-columns", 3, "horizontal"],
      ["four-columns", 4, "horizontal"],
      ["two-rows", 2, "vertical"],
      ["three-rows", 3, "vertical"],
      ["grid-2x2", 4, "vertical"],
      ["grid-3x3", 9, "vertical"],
    ]) {
      it(`creates ${preset} from one empty pane on the first dispatch`, async () => {
        const center = lumine.workspace.getCenter();
        assert.equal(getPanes().length, 1);
        assert.deepEqual(getPanes()[0].getItems(), []);

        dispatch(`quick-layout:${preset}`);
        await settle();
        assert.equal(getPanes().length, paneCount);
        assert.equal(center.paneContainer.getRoot().getOrientation(), orientation);
        for (const pane of getPanes()) {
          assert.deepEqual(pane.getItems(), []);
        }

        dispatch(`quick-layout:${preset}`);
        await settle();
        assert.equal(getPanes().length, paneCount);
      });
    }

    it("creates two columns and returns to one pane", async () => {
      await lumine.workspace.open();
      dispatch("quick-layout:two-columns");
      await settle();
      assert.equal(getPanes().length, 2);

      dispatch("quick-layout:one-pane");
      await settle();
      assert.equal(getPanes().length, 1);
    });

    it("creates three columns", async () => {
      await lumine.workspace.open();
      dispatch("quick-layout:three-columns");
      await settle();
      assert.equal(getPanes().length, 3);
    });

    it("creates a 2x2 grid", async () => {
      await lumine.workspace.open();
      dispatch("quick-layout:grid-2x2");
      await settle();
      assert.equal(getPanes().length, 4);
    });

    it("keeps the active editor while splitting a grid without publishing empty panes", (t) => {
      const pane = getPanes()[0];
      const editor = lumine.workspace.buildTextEditor();
      pane.activateItem(editor);
      const center = lumine.workspace.getCenter();
      const changes = [];
      const subscription = center.onDidChangeActivePaneItem((item) => changes.push(item?.id));
      t.after(() => subscription.dispose());

      dispatch("quick-layout:grid-3x3");

      assert.equal(getPanes().length, 9);
      assert.equal(center.getActivePane().id, pane.id);
      assert.equal(center.getActivePaneItem()?.id, editor.id);
      assert.deepEqual(changes, []);
    });

    it("leaves an existing grid and its tabs in place when reapplying a preset", () => {
      dispatch("quick-layout:grid-2x2");
      const panes = getPanes();
      const editors = panes.map((pane) => {
        const editor = lumine.workspace.buildTextEditor();
        pane.activateItem(editor);
        return editor;
      });
      panes[2].activate();
      dispatch("quick-layout:grid-2x2");
      assert.deepEqual(
        getPanes().map((pane) => pane.id),
        panes.map((pane) => pane.id),
      );
      assert.deepEqual(
        getPanes().map((pane) => pane.getActiveItem()?.id),
        editors.map((editor) => editor.id),
      );
      assert.equal(lumine.workspace.getCenter().getActivePane().id, panes[2].id);
    });

    it("keeps the active item focused when reducing panes", async () => {
      const editor = await lumine.workspace.open();
      dispatch("quick-layout:two-columns");
      await settle();
      dispatch("quick-layout:one-pane");
      await settle();
      assert.equal(lumine.workspace.getCenter().getActivePane().getActiveItem(), editor);
    });

    it("keeps a tab opened by an observer while collapsing a pane", (t) => {
      const first = getPanes()[0];
      const moving = lumine.workspace.buildTextEditor();
      const second = first.splitRight({ items: [moving], activate: false });
      const incoming = lumine.workspace.buildTextEditor();
      const listener = second.onDidRemoveItem(({ item }) => {
        if (item === moving) second.addItem(incoming);
      });
      t.after(() => listener.dispose());
      const warning = t.mock.method(lumine.notifications, "addWarning", () => {});

      dispatch("quick-layout:one-pane");

      assert.equal(first.getActiveItem()?.id, moving.id);
      assert.equal(second.isDestroyed(), false);
      assert.equal(second.getActiveItem()?.id, incoming.id);
      assert.equal(incoming.isDestroyed(), false);
      assert.equal(warning.mock.callCount(), 1);
    });

    it("reports the true insertion index when preserving the middle pane", (t) => {
      const first = getPanes()[0];
      const editors = Array.from({ length: 3 }, () => lumine.workspace.buildTextEditor());
      first.activateItem(editors[0]);
      const middle = first.splitRight({ items: [editors[1]] });
      middle.splitRight({ items: [editors[2]], activate: false });
      const indices = [];
      const listener = middle.onDidAddItem(({ item, index }) => {
        indices.push([index, middle.getItems().indexOf(item)]);
      });
      t.after(() => listener.dispose());
      dispatch("quick-layout:one-pane");
      assert.deepEqual(indices, [
        [0, 0],
        [2, 2],
      ]);
      assert.deepEqual(
        middle.getItems().map((item) => item.id),
        editors.map((item) => item.id),
      );
      assert.equal(middle.getActiveItem().id, editors[1].id);
    });

    it("keeps the active right pane without publishing temporary active items", async () => {
      const leftEditor = await lumine.workspace.open();
      dispatch("quick-layout:two-columns");
      await settle();
      const rightPane = getPanes()[1];
      const rightEditor = lumine.workspace.buildTextEditor();
      rightEditor.setText("right pane text");
      rightPane.activateItem(rightEditor);
      rightPane.activate();
      lumine.config.set("core.destroyEmptyPanes", true);
      const activeItems = [];
      const subscription = lumine.workspace
        .getCenter()
        .onDidChangeActivePaneItem((item) => activeItems.push(item));

      dispatch("quick-layout:one-pane");
      await settle();
      subscription.dispose();

      assert.deepEqual(getPanes(), [rightPane]);
      assert.equal(rightPane.getActiveItem(), rightEditor);
      assert.deepEqual(rightPane.getItems(), [leftEditor, rightEditor]);
      assert.deepEqual(activeItems, []);
      const rightEditorElement = lumine.views.getView(rightEditor);
      assert.equal(rightEditorElement.isConnected, true);
      assert.ok(rightEditorElement.textContent.includes("right pane text"));
    });
  });

  describe("ordered moves between populated panes", () => {
    function populate(counts) {
      const initial = getPanes()[0];
      let pane = initial;
      const editors = [];
      for (const [index, count] of counts.entries()) {
        if (index) pane = pane.splitRight({ activate: false });
        for (let i = 0; i < count; i++) {
          const editor = lumine.workspace.buildTextEditor();
          pane.addItem(editor, { index: i });
          editors.push(editor);
        }
      }
      return editors;
    }

    for (const [action, before, after] of [
      ["redistribute", [5, 2], [4, 3]],
      ["redistribute", [1, 1, 7], [3, 3, 3]],
      ["sequentize", [3, 1, 4], [6, 1, 1]],
      ["sequentize", [0, 3, 1], [2, 1, 1]],
    ]) {
      it(`keeps tab order and empty destinations when applying ${action} to ${before}`, (t) => {
        const previous = lumine.config.get("core.destroyEmptyPanes");
        t.after(() => lumine.config.set("core.destroyEmptyPanes", previous));
        lumine.config.set("core.destroyEmptyPanes", true);
        const editors = populate(before);
        const panes = getPanes();
        const active = panes[1].getActiveItem();
        panes[1].activate();
        const center = lumine.workspace.getCenter();
        const changes = [];
        const subscription = center.onDidChangeActivePaneItem((item) => changes.push(item?.id));
        t.after(() => subscription.dispose());

        dispatch(`quick-layout:${action}`);
        assert.deepEqual(
          getPanes().map((pane) => pane.id),
          panes.map((pane) => pane.id),
        );
        assert.deepEqual(
          getPanes().map((pane) => pane.getItems().length),
          after,
        );
        assert.deepEqual(
          getPanes().flatMap((pane) => pane.getItems().map((item) => item.id)),
          editors.map((editor) => editor.id),
        );
        assert.equal(center.getActivePaneItem()?.id, active.id);
        assert.ok(changes.length <= 1);
        assert.ok(changes.every((id) => id === active.id));
      });
    }
  });

  describe("item distribution", () => {
    beforeEach(async () => {
      for (let i = 0; i < 4; i++) {
        await lumine.workspace.open();
      }
      dispatch("quick-layout:two-columns");
      await settle();
    });

    it("redistributes items equally across panes", async () => {
      dispatch("quick-layout:redistribute");
      await settle();
      assert.deepEqual(
        getPanes().map((pane) => pane.getItems().length),
        [2, 2],
      );
    });

    it("sequentizes items with overflow in the first pane", async () => {
      dispatch("quick-layout:sequentize");
      await settle();
      assert.deepEqual(
        getPanes().map((pane) => pane.getItems().length),
        [3, 1],
      );
    });
  });

  describe("title-bar service consumption", () => {
    let titleBar;

    function createFakeTitleBar() {
      const element = document.createElement("div");
      const tiles = [];
      return {
        element,
        tiles,
        addItem({ item, priority }) {
          const tile = {
            item,
            priority,
            destroy() {
              tiles.splice(tiles.indexOf(tile), 1);
              item.remove();
            },
          };
          tiles.push(tile);
          element.appendChild(item);
          return tile;
        },
      };
    }

    beforeEach(() => {
      titleBar = createFakeTitleBar();
      mainModule.consumeWindowTitleBar(titleBar, { window: lumine.workspace.getMainWindow() });
    });

    it("adds dock, layout and full screen buttons as control tiles", () => {
      assert.equal(titleBar.tiles.length, 10);
      assert.equal(titleBar.element.querySelectorAll(".quick-layout-toggle").length, 3);
      assert.equal(titleBar.element.querySelectorAll(".quick-layout-layout").length, 6);
      const fullScreen = titleBar.tiles.at(-1);
      assert.equal(fullScreen.item.classList.contains("quick-layout-full-screen"), true);
      assert.ok(fullScreen.priority > titleBar.tiles.at(-2).priority);
    });

    it("removes and restores buttons when settings change", () => {
      lumine.config.set("quick-layout.showLayoutButtons", false);
      assert.equal(titleBar.tiles.length, 4);
      assert.equal(titleBar.element.querySelectorAll(".quick-layout-layout").length, 0);

      lumine.config.set("quick-layout.showLayoutButtons", true);
      assert.equal(titleBar.tiles.length, 10);

      lumine.config.set("quick-layout.showDockButtons", false);
      assert.equal(titleBar.element.querySelectorAll(".quick-layout-toggle").length, 0);
    });

    it("configures full screen independently and removes detached handlers", (t) => {
      const selector = ".quick-layout-full-screen";
      const button = titleBar.element.querySelector(selector);
      const otherButtons = [...titleBar.element.children].filter((item) => item !== button);
      lumine.config.set("quick-layout.showFullScreenButton", false);
      assert.equal(titleBar.element.querySelector(selector), null);
      assert.deepEqual([...titleBar.element.children], otherButtons);
      const dispatch = t.mock.method(lumine.commands, "dispatch", () => {});
      button.click();
      assert.equal(dispatch.mock.callCount(), 0);

      lumine.config.set("quick-layout.showFullScreenButton", true);
      const restored = titleBar.element.querySelector(selector);
      assert.notEqual(restored, button);
      assert.equal(titleBar.tiles.length, 10);
      lumine.config.set("quick-layout.showDockButtons", false);
      lumine.config.set("quick-layout.showLayoutButtons", false);
      assert.deepEqual([...titleBar.element.children], [restored]);
      restored.click();
      assert.deepEqual(globalThis.callArgs(dispatch), [
        [workspaceElement, "window:toggle-full-screen"],
      ]);
    });

    it("toggles a dock when its button is clicked", () => {
      const button = titleBar.element.querySelector("#quick-layout-toggle-left-dock");
      assert.notEqual(button, null);
      button.click();
      assert.equal(lumine.workspace.getLeftDock().isVisible(), true);
    });

    it("updates the dock button icon on visibility change", () => {
      const button = titleBar.element.querySelector("#quick-layout-toggle-left-dock");
      const closedIcon = button.innerHTML;
      lumine.workspace.getLeftDock().show();
      assert.notEqual(button.innerHTML, closedIcon);
      lumine.workspace.getLeftDock().hide();
      assert.equal(button.innerHTML, closedIcon);
    });
  });
});
