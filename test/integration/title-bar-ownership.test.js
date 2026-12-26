const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");

describe("quick-layout title-bar service ownership", () => {
  let mainModule, bars, providers, tooltips, dockSubscriptions;

  function provide(bar) {
    const provider = lumine.packages.serviceHub.provide("title-bar", "2.0.0", {
      observeWindows(callback) {
        return callback(bar, { window: lumine.workspace.getMainWindow() });
      },
    });
    providers.push(provider);
    return provider;
  }

  function createBar() {
    const { ControlTiles } = require(
      path.join(lumine.packages.resolvePackagePath("title-bar"), "lib/control-tiles"),
    );
    const element = document.createElement("div");
    globalThis.attachToDOM(element);
    const bar = new ControlTiles(element);
    bars.push(bar);
    return bar;
  }

  beforeEach(async (t) => {
    globalThis.attachToDOM(lumine.views.getView(lumine.workspace));
    mainModule = (await lumine.packages.activatePackage("quick-layout")).mainModule;
    bars = [];
    providers = [];
    tooltips = [];
    dockSubscriptions = [];
    const addTooltip = lumine.tooltips.add.bind(lumine.tooltips);
    t.mock.method(lumine.tooltips, "add", (...args) => {
      const subscription = addTooltip(...args);
      t.mock.method(subscription, "dispose");
      tooltips.push(subscription);
      return subscription;
    });
    for (const dock of [
      lumine.workspace.getLeftDock(),
      lumine.workspace.getBottomDock(),
      lumine.workspace.getRightDock(),
    ]) {
      const subscribe = dock.onDidChangeVisible.bind(dock);
      t.mock.method(dock, "onDidChangeVisible", (callback) => {
        const subscription = subscribe(callback);
        t.mock.method(subscription, "dispose");
        dockSubscriptions.push(subscription);
        return subscription;
      });
    }
  });

  afterEach(async () => {
    for (const provider of providers) provider.dispose();
    if (lumine.packages.isPackageActive("quick-layout")) {
      await lumine.packages.deactivatePackage("quick-layout");
    }
    for (const bar of bars) bar.destroy();
  });

  it("owns controls independently for overlapping bars delivered by the service hub", () => {
    const oldBar = createBar();
    const oldProvider = provide(oldBar);
    const currentBar = createBar();
    provide(currentBar);
    assert.equal(oldBar.getTiles().length, 10);
    assert.equal(currentBar.getTiles().length, 10);
    const currentButton = currentBar.element.querySelector("#quick-layout-toggle-left-dock");

    oldProvider.dispose();

    assert.equal(oldBar.getTiles().length, 0);
    assert.equal(currentBar.getTiles().length, 10);
    assert.equal(currentButton?.isConnected, true);
    currentButton?.click();
    assert.equal(lumine.workspace.getLeftDock().isVisible(), true);
  });

  it("shares one bar's controls until the last provider of the same object retires", () => {
    const bar = createBar();
    const first = provide(bar);
    const second = provide(bar);
    const button = bar.element.querySelector("#quick-layout-toggle-left-dock");
    assert.equal(bar.getTiles().length, 10);
    first.dispose();
    assert.equal(bar.getTiles().length, 10);
    assert.equal(bar.element.querySelector("#quick-layout-toggle-left-dock"), button);

    second.dispose();
    assert.equal(bar.getTiles().length, 0);
  });

  it("applies configuration to every live bar without replacing unaffected controls", () => {
    const oldBar = createBar();
    provide(oldBar);
    const currentBar = createBar();
    provide(currentBar);
    const dockButton = currentBar.element.querySelector("#quick-layout-toggle-left-dock");
    lumine.config.set("quick-layout.showLayoutButtons", false);
    assert.equal(oldBar.getTiles().length, 4);
    assert.equal(currentBar.getTiles().length, 4);
    lumine.config.set("quick-layout.showLayoutButtons", true);
    assert.equal(oldBar.getTiles().length, 10);
    assert.equal(currentBar.getTiles().length, 10);
    assert.equal(currentBar.element.querySelector("#quick-layout-toggle-left-dock"), dockButton);
    lumine.config.set("quick-layout.showFullScreenButton", false);
    for (const bar of [oldBar, currentBar]) {
      assert.equal(bar.getTiles().length, 9);
      assert.equal(bar.element.querySelector(".quick-layout-full-screen"), null);
    }
    lumine.config.set("quick-layout.showFullScreenButton", true);
    for (const bar of [oldBar, currentBar]) {
      assert.equal(
        bar.getTiles().at(-1).getItem().classList.contains("quick-layout-full-screen"),
        true,
      );
    }
  });

  it("removes the retired bar's tooltips, dock listeners and detached button handlers", () => {
    const oldBar = createBar();
    const oldProvider = provide(oldBar);
    const oldButton = oldBar.element.querySelector("#quick-layout-toggle-left-dock");
    const oldTooltips = tooltips.slice();
    const oldDockSubscriptions = dockSubscriptions.slice();
    const currentBar = createBar();
    provide(currentBar);
    oldProvider.dispose();
    const icon = oldButton.innerHTML;
    oldButton.click();
    assert.equal(lumine.workspace.getLeftDock().isVisible(), false);
    lumine.workspace.getLeftDock().show();
    assert.equal(oldButton.innerHTML, icon);
    assert.equal(oldButton.isConnected, false);
    for (const subscription of [...oldTooltips, ...oldDockSubscriptions]) {
      assert.equal(subscription.dispose.mock.callCount(), 1);
    }
    for (const subscription of tooltips.slice(oldTooltips.length)) {
      assert.equal(subscription.dispose.mock.callCount(), 0);
    }
  });

  it("retains an older live bar when the newer provider disappears first", () => {
    const oldBar = createBar();
    provide(oldBar);
    const currentBar = createBar();
    provide(currentBar).dispose();
    assert.equal(oldBar.getTiles().length, 10);
    assert.equal(currentBar.getTiles().length, 0);
    lumine.config.set("quick-layout.showDockButtons", false);
    assert.equal(oldBar.getTiles().length, 7);
  });

  it("does not let a retired activation's direct edge remove newer controls on the same bar", async () => {
    const bar = createBar();
    const oldEdge = mainModule.consumeWindowTitleBar(bar, {
      window: lumine.workspace.getMainWindow(),
    });
    await lumine.packages.deactivatePackage("quick-layout");
    mainModule = (await lumine.packages.activatePackage("quick-layout")).mainModule;
    const currentEdge = mainModule.consumeWindowTitleBar(bar, {
      window: lumine.workspace.getMainWindow(),
    });
    oldEdge.dispose();
    assert.equal(bar.getTiles().length, 10);
    currentEdge.dispose();
    assert.equal(bar.getTiles().length, 0);
  });
});
