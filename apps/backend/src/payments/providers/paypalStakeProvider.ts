import type { StakeProvider } from "@duet/shared";

export const paypalStakeProvider: StakeProvider = {
  async placeHold() {
    throw new Error("PayPal stake provider not implemented");
  },
  async captureHold() {
    throw new Error("PayPal stake provider not implemented");
  },
  async voidHold() {
    throw new Error("PayPal stake provider not implemented");
  },
};
