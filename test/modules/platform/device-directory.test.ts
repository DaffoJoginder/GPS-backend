import { describe, expect, it, vi } from "vitest";
import {
  withDirectoryChanges,
  type DeviceDirectory,
} from "../../../src/modules/platform/index.js";

function fakeDirectory() {
  return {
    markKnown: vi.fn<DeviceDirectory["markKnown"]>().mockResolvedValue(),
    forget: vi.fn<DeviceDirectory["forget"]>().mockResolvedValue(),
    mapVehicle: vi.fn<DeviceDirectory["mapVehicle"]>().mockResolvedValue(),
    unmapVehicle: vi.fn<DeviceDirectory["unmapVehicle"]>().mockResolvedValue(),
    announce: vi.fn<DeviceDirectory["announce"]>().mockResolvedValue(),
  };
}

describe("withDirectoryChanges", () => {
  it("announces the IMEIs after the transaction succeeds", async () => {
    const directory = fakeDirectory();
    const result = await withDirectoryChanges(directory, async (stage) => {
      await stage(
        ["111"],
        () => directory.mapVehicle("111", "v-1"),
        () => directory.unmapVehicle("111"),
      );
      expect(directory.announce).not.toHaveBeenCalled(); // not mid-transaction
      return "done";
    });
    expect(result).toBe("done");
    expect(directory.announce).toHaveBeenCalledWith(["111"]);
    expect(directory.unmapVehicle).not.toHaveBeenCalled();
  });

  it("undoes a write when the transaction fails after it (e.g. the commit)", async () => {
    const directory = fakeDirectory();
    await expect(
      withDirectoryChanges(directory, async (stage) => {
        await stage(
          ["111"],
          () => directory.mapVehicle("111", "v-1"),
          () => directory.unmapVehicle("111"),
        );
        throw new Error("commit failed");
      }),
    ).rejects.toThrow("commit failed");
    expect(directory.unmapVehicle).toHaveBeenCalledWith("111");
    expect(directory.announce).toHaveBeenCalledWith(["111"]);
  });

  it("has nothing to undo or announce when the write itself fails", async () => {
    const directory = fakeDirectory();
    directory.markKnown.mockRejectedValueOnce(new Error("valkey down"));
    await expect(
      withDirectoryChanges(directory, async (stage) => {
        await stage(
          ["111"],
          () => directory.markKnown(["111"]),
          () => directory.forget(["111"]),
        );
      }),
    ).rejects.toThrow("valkey down");
    expect(directory.forget).not.toHaveBeenCalled();
    expect(directory.announce).not.toHaveBeenCalled();
  });

  it("keeps the transaction's result when only the announce fails", async () => {
    const directory = fakeDirectory();
    directory.announce.mockRejectedValueOnce(new Error("valkey blip"));
    await expect(
      withDirectoryChanges(directory, async (stage) => {
        await stage(
          ["111"],
          () => directory.forget(["111"]),
          () => directory.markKnown(["111"]),
        );
        return 42;
      }),
    ).resolves.toBe(42);
  });
});
