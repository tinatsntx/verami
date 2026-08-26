import { describe, expect, it } from "vitest";

import {
  hasConfirmedOutsideTexasSignal,
  hasTexasAdmissionSignal,
  isTexasLocation,
  isTexasState,
  isTexasZip,
  TEXAS_LAUNCH_REGION_KEY,
  TEXAS_LAUNCH_REGION_NAME,
} from "./launchRegion";

describe("launchRegion", () => {
  it("uses Texas as the statewide beta region", () => {
    expect(TEXAS_LAUNCH_REGION_KEY).toBe("texas");
    expect(TEXAS_LAUNCH_REGION_NAME).toBe("Texas");
  });

  it("recognizes Texas state names and abbreviations", () => {
    expect(isTexasState("TX")).toBe(true);
    expect(isTexasState("Texas")).toBe(true);
    expect(isTexasState("tx.")).toBe(true);
    expect(isTexasState("OK")).toBe(false);
  });

  it("recognizes Texas ZIP bands without treating neighboring ZIPs as Texas", () => {
    expect(isTexasZip("78701")).toBe(true);
    expect(isTexasZip("73301-1234")).toBe(true);
    expect(isTexasZip("88501")).toBe(true);
    expect(isTexasZip("75001")).toBe(true);
    expect(isTexasZip("74999")).toBe(false);
    expect(isTexasZip("73001")).toBe(false);
    expect(isTexasZip("10001")).toBe(false);
  });

  it("accepts an explicit Texas signal from state, ZIP, or city text", () => {
    expect(isTexasLocation({ state: "TX", city: "Austin", zip: null })).toBe(true);
    expect(isTexasLocation({ state: null, city: "Austin", zip: "78701" })).toBe(true);
    expect(isTexasLocation({ state: null, city: "Austin, TX", zip: null })).toBe(true);
    expect(isTexasLocation({ state: "OK", city: "Tulsa", zip: "74101" })).toBe(false);
    expect(isTexasLocation(null)).toBe(false);
  });

  it("recognizes only server-issued Texas admission reasons", () => {
    expect(hasTexasAdmissionSignal(["TEXAS_STATEWIDE"])).toBe(true);
    expect(hasTexasAdmissionSignal(["GPS_IN_TEXAS"])).toBe(true);
    expect(hasTexasAdmissionSignal(["STATE_IN_TEXAS"])).toBe(true);
    expect(hasTexasAdmissionSignal(["STATE_IN_TEXAS_COARSE"])).toBe(true);
    expect(hasTexasAdmissionSignal(["IP_STATE_IN_TEXAS_COARSE"])).toBe(true);
    expect(hasTexasAdmissionSignal(["IP_IN_TEXAS_COARSE"])).toBe(true);
    expect(hasTexasAdmissionSignal(["GPS_OUT_OF_TEXAS"])).toBe(false);
    expect(hasTexasAdmissionSignal(undefined)).toBe(false);
  });

  it("only permits a waitlist CTA after a hard server outside-Texas decision", () => {
    expect(hasConfirmedOutsideTexasSignal("OUT_OF_PILOT", ["GPS_OUT_OF_TEXAS"])).toBe(true);
    expect(hasConfirmedOutsideTexasSignal("OUT_OF_PILOT", ["IP_OUT_OF_TEXAS"])).toBe(true);
    expect(hasConfirmedOutsideTexasSignal("OUT_OF_PILOT", ["ZIP_OUT_OF_PILOT_COARSE"])).toBe(true);
    expect(hasConfirmedOutsideTexasSignal("UNKNOWN", ["IP_OUT_OF_TEXAS"])).toBe(false);
    expect(hasConfirmedOutsideTexasSignal("OUT_OF_PILOT", ["LOW_ACCURACY_GPS"])).toBe(false);
    expect(hasConfirmedOutsideTexasSignal("OUT_OF_PILOT", ["GPS_OUT_OF_PILOT"])).toBe(false);
  });
});
