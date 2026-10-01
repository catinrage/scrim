/**
 * The disposal scope (core/scope.ts): what an owner with an end lets go of,
 * taken as it is made and released together — once, the last taken first,
 * each release whatever the others do.
 */
import { describe, expect, test } from "bun:test";
import { Scope, type ListenTarget } from "../src/core/scope";

/** Something to listen on, which counts its listeners. */
function target(): ListenTarget & { readonly count: number; fire(type: string): void } {
  const all: { type: string; handler: EventListener }[] = [];
  return {
    addEventListener: (type, handler) => void all.push({ type, handler }),
    removeEventListener: (type, handler) => {
      const at = all.findIndex((l) => l.type === type && l.handler === handler);
      if (at >= 0) all.splice(at, 1);
    },
    get count() {
      return all.length;
    },
    fire: (type) => {
      for (const l of [...all]) if (l.type === type) l.handler({ type } as Event);
    },
  };
}

describe("a disposal scope", () => {
  test("releases what it took, the last taken first, once", () => {
    const scope = new Scope();
    const order: string[] = [];
    scope.add(() => order.push("first"));
    scope.add({ dispose: () => order.push("second") });
    scope.add([() => order.push("third"), [{ dispose: () => order.push("fourth") }], null, undefined]);
    expect(scope.size).toBe(4);
    expect(scope.disposed).toBe(false);
    expect(scope.dispose()).toEqual([]);
    expect(order).toEqual(["fourth", "third", "second", "first"]);
    expect([scope.size, scope.disposed]).toEqual([0, true]);
    // Again: nothing.
    expect(scope.dispose()).toEqual([]);
    expect(order).toHaveLength(4);
  });

  test("an object's dispose keeps its `this`; nothing given is nothing taken", () => {
    const scope = new Scope();
    const thing = {
      gone: false,
      dispose() {
        this.gone = true;
      },
    };
    scope.add(thing).add(undefined).add(null);
    expect(scope.size).toBe(1);
    scope.dispose();
    expect(thing.gone).toBe(true);
  });

  test("a release that throws does not stop the others; what failed is named", () => {
    const scope = new Scope();
    let released = 0;
    scope.add(() => void released++, "radar dispose");
    scope.add(() => {
      throw new Error("no such node");
    }, "hud dispose");
    scope.add(() => {
      throw "a string";
    });
    scope.add(() => void released++);
    expect(scope.dispose()).toEqual(["a string", "hud dispose: no such node"]);
    expect(released).toBe(2);
  });

  test("what an ended scope is given is released at once: a late arrival never outlives it", () => {
    const scope = new Scope();
    scope.dispose();
    let released = 0;
    scope.add(() => void released++);
    expect([released, scope.size]).toEqual([1, 0]);
    const t = target();
    scope.listen(t, "keydown", () => {});
    expect(t.count).toBe(0);
  });

  test("a release may add to the scope while it ends: that goes too", () => {
    const scope = new Scope();
    const order: string[] = [];
    scope.add(() => {
      order.push("outer");
      scope.add(() => order.push("late"));
    });
    scope.dispose();
    expect(order).toEqual(["outer", "late"]);
    expect(scope.size).toBe(0);
  });

  test("listen attaches and remembers in one call; the handler hears until the end, with the options it was added with", () => {
    const scope = new Scope();
    const t = target();
    let heard = 0;
    const removed: unknown[] = [];
    const real = t.removeEventListener;
    t.removeEventListener = (type, handler, options) => {
      removed.push(options);
      real(type, handler, options);
    };
    scope.listen(t, "keydown", () => void heard++, true);
    scope.listen(t, "blur", () => void heard++);
    expect(t.count).toBe(2);
    t.fire("keydown");
    expect(heard).toBe(1);
    scope.dispose();
    expect(t.count).toBe(0);
    expect(removed).toEqual([undefined, true]);
    t.fire("keydown");
    expect(heard).toBe(1);
  });

  test("a timer fires unless the scope ends first", async () => {
    const scope = new Scope();
    let fired = 0;
    scope.timeout(() => void fired++, 1);
    await new Promise((resolve) => setTimeout(resolve, 15));
    expect(fired).toBe(1);
    scope.timeout(() => void fired++, 1);
    scope.dispose();
    await new Promise((resolve) => setTimeout(resolve, 15));
    expect(fired).toBe(1);
  });
});
