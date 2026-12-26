const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
describe("quick-layout presentation windows", () => {
  let titleBar;
  beforeEach(async () => {
    globalThis.attachToDOM(lumine.workspace.getElement());
    titleBar = (await lumine.packages.activatePackage("title-bar")).mainModule.provideTitleBar();
    await lumine.packages.activatePackage("quick-layout");
  });
  afterEach(async () => {
    await lumine.workspace.discardEditorWindows();
  });

  async function settle() {
    for (let i = 0; i < 20; i++) await Promise.resolve();
  }

  it("adds layout controls to existing and future windows, with docks only in main", async () => {
    const extra = await lumine.workspace.openEditorWindow({ show: false });
    assert.equal(titleBar.forWindow(extra).getTiles().length, 7);
    assert.equal(extra.getElement().querySelectorAll(".quick-layout-layout").length, 6);
    assert.equal(extra.getElement().querySelectorAll(".quick-layout-toggle").length, 0);
    assert.equal(extra.getElement().querySelectorAll(".quick-layout-full-screen").length, 1);
    const main = lumine.workspace.getMainWindow();
    assert.equal(main.getElement().querySelectorAll(".quick-layout-toggle").length, 3);
    extra.getElement().querySelector("#quick-layout-grid-2x2").click();
    await settle();
    assert.equal(extra.getEditorContainer().getPanes().length, 4);
    assert.equal(main.getEditorContainer().getPanes().length, 1);
    await lumine.packages.deactivatePackage("quick-layout");
    for (const window of lumine.workspace.getWindows())
      assert.equal(window.getElement().querySelectorAll(".quick-layout").length, 0);
  });

  it("captures the invoking container while the global editor belongs to another window", async () => {
    const main = lumine.workspace.getMainWindow();
    const mainEditor = await lumine.workspace.open();
    const extra = await lumine.workspace.openEditorWindow({ show: false });
    const extraEditor = lumine.workspace.buildTextEditor();
    extra.getEditorContainer().getActivePane().activateItem(extraEditor, { activatePane: true });
    assert.equal(lumine.workspace.getActiveTextEditor(), extraEditor);
    lumine.commands.dispatch(main.getElement(), "quick-layout:grid-3x3");
    extra.getEditorContainer().getActivePane().activate();
    await settle();
    assert.equal(main.getEditorContainer().getPanes().length, 9);
    assert.equal(extra.getEditorContainer().getPanes().length, 1);
    assert.deepEqual(extra.getEditorContainer().getPaneItems(), [extraEditor]);
    assert.deepEqual(main.getEditorContainer().getPaneItems(), [mainEditor]);
  });

  it("finishes a grid command before the next layout command changes the same window", async () => {
    const extra = await lumine.workspace.openEditorWindow({ show: false });
    const target = extra.getElement();
    const container = extra.getEditorContainer();
    const main = lumine.workspace.getMainWindow().getEditorContainer();

    await lumine.commands.dispatch(target, "quick-layout:grid-3x3");
    assert.equal(container.getPanes().length, 9);

    await lumine.commands.dispatch(target, "quick-layout:one-pane");
    await settle();

    assert.equal(container.getPanes().length, 1);
    assert.equal(main.getPanes().length, 1);
  });

  it("redistributes only tabs in the invoking window", async () => {
    const mainEditor = await lumine.workspace.open();
    const extra = await lumine.workspace.openEditorWindow({ show: false });
    const pane = extra.getEditorContainer().getActivePane();
    const editors = [lumine.workspace.buildTextEditor(), lumine.workspace.buildTextEditor()];
    for (const editor of editors) pane.addItem(editor);
    pane.splitRight({ activate: false });
    lumine.commands.dispatch(extra.getElement(), "quick-layout:redistribute");
    await settle();
    assert.deepEqual(
      extra
        .getEditorContainer()
        .getPanes()
        .map((pane) => pane.getItems().length),
      [1, 1],
    );
    assert.deepEqual(lumine.workspace.getMainWindow().getEditorContainer().getPaneItems(), [
      mainEditor,
    ]);
  });
});
