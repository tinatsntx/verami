import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { BasicsStep } from "../BasicsStep";
import { createEmptyDraft, type IntakeDraft } from "../../../schemas/intake";

const navigate = vi.fn();
const saveDraft = vi.fn().mockResolvedValue(undefined);
const updateDraft = vi.fn();
let draft: IntakeDraft;

vi.mock("react-router-dom", async () => ({
  ...await vi.importActual<typeof import("react-router-dom")>("react-router-dom"),
  useNavigate: () => navigate,
}));

vi.mock("../../../hooks/useIntakeWizard", () => ({
  useIntakeWizard: () => ({
    draft,
    updateDraft,
    validateSection: () => true,
    setCurrentStep: vi.fn(),
    saveDraft,
    saving: false,
    validationErrors: {},
    fieldErrors: {},
  }),
}));

describe("BasicsStep height", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    draft = createEmptyDraft();
    draft.basics = {
      displayName: "Jamie",
      birthdate: "1989-02-14",
      genderIdentities: ["Woman"],
      sexualOrientations: ["Straight"],
      relationshipStyles: ["Monogamous"],
      relationshipIntent: "long_term",
    };
    updateDraft.mockImplementation((section: keyof IntakeDraft, updates: Partial<IntakeDraft[typeof section]>) => {
      Object.assign(draft[section], updates);
    });
  });

  it.each([
    ["5", "6", 168],
    ["5", "0", 152],
    ["5", "11", 180],
    ["3", "0", 91],
    ["8", "11", 272],
  ])("saves %s feet %s inches as %s cm using mobile pickers", async (feet, inches, heightCm) => {
    const user = userEvent.setup();
    render(<BasicsStep />);

    await user.selectOptions(screen.getByRole("combobox", { name: "Feet" }), feet);
    await user.selectOptions(screen.getByRole("combobox", { name: "Inches" }), inches);
    await user.click(screen.getByRole("button", { name: "Save and continue" }));

    expect(draft.basics.heightCm).toBe(heightCm);
    expect(saveDraft).toHaveBeenCalledWith({ currentStep: "location" });
    expect(navigate).toHaveBeenCalled();
  });

  it("requires both parts instead of silently saving only feet", async () => {
    const user = userEvent.setup();
    render(<BasicsStep />);
    await user.selectOptions(screen.getByLabelText("Feet", { exact: true }), "5");
    await user.click(screen.getByRole("button", { name: "Save and continue" }));

    expect(screen.getByRole("alert")).toHaveTextContent("Select both feet and inches, or leave both blank.");
    expect(draft.basics.heightCm).toBeUndefined();
    expect(saveDraft).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();

    await user.selectOptions(screen.getByLabelText("Inches", { exact: true }), "6");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Save and continue" }));
    expect(draft.basics.heightCm).toBe(168);
    expect(navigate).toHaveBeenCalled();
  });

  it("restores saved height and keeps conversions in sync in both directions", async () => {
    draft.basics.heightCm = 168;
    const user = userEvent.setup();
    render(<BasicsStep />);
    expect(screen.getByLabelText("Feet", { exact: true })).toHaveValue("5");
    expect(screen.getByLabelText("Inches", { exact: true })).toHaveValue("6");
    await user.click(screen.getByRole("button", { name: "cm" }));
    expect(screen.getByLabelText("Centimeters")).toHaveValue("168");
    await user.clear(screen.getByLabelText("Centimeters"));
    await user.type(screen.getByLabelText("Centimeters"), "180");
    await user.click(screen.getByRole("button", { name: "Feet and inches" }));
    expect(screen.getByLabelText("Feet", { exact: true })).toHaveValue("5");
    expect(screen.getByLabelText("Inches", { exact: true })).toHaveValue("11");
    await user.selectOptions(screen.getByLabelText("Inches", { exact: true }), "6");
    await user.click(screen.getByRole("button", { name: "cm" }));
    expect(screen.getByLabelText("Centimeters")).toHaveValue("168");
    expect(draft.basics.heightCm).toBe(168);
  });

  it("lets a member omit height", async () => {
    const user = userEvent.setup();
    render(<BasicsStep />);
    await user.click(screen.getByRole("button", { name: "Save and continue" }));
    expect(draft.basics.heightCm).toBeUndefined();
    expect(navigate).toHaveBeenCalled();
  });

  it("restores height when a saved draft arrives after the initial render", () => {
    const { rerender } = render(<BasicsStep />);
    draft.basics.heightCm = 168;
    rerender(<BasicsStep />);
    expect(screen.getByLabelText("Feet", { exact: true })).toHaveValue("5");
    expect(screen.getByLabelText("Inches", { exact: true })).toHaveValue("6");
  });

  it.each(["02141989", "02/14/1989", "1989-02-14"])("accepts birthday entry %s and saves an ISO date", async (value) => {
    const { rerender } = render(<BasicsStep />);
    fireEvent.change(screen.getByLabelText("Date of birth"), { target: { value } });
    rerender(<BasicsStep />);
    expect(screen.getByRole("button", { name: "Save and continue" })).toBeEnabled();
    await userEvent.click(screen.getByRole("button", { name: "Save and continue" }));
    expect(draft.basics.birthdate).toBe("1989-02-14");
    expect(navigate).toHaveBeenCalled();
  });

  it.each(["02311989", "02142020", "021419", "13011989"])("blocks invalid or underage birthday %s and accepts a correction", async (value) => {
    const { rerender } = render(<BasicsStep />);
    const input = screen.getByLabelText("Date of birth");
    fireEvent.change(input, { target: { value } });
    rerender(<BasicsStep />);
    fireEvent.blur(input);
    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save and continue" })).toBeDisabled();
    expect(navigate).not.toHaveBeenCalled();
    fireEvent.change(input, { target: { value: "02141989" } });
    rerender(<BasicsStep />);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save and continue" })).toBeEnabled();
  });

  it("rejects an out-of-range metric height and accepts a correction", async () => {
    const user = userEvent.setup();
    render(<BasicsStep />);
    await user.click(screen.getByRole("button", { name: "cm" }));
    await user.type(screen.getByLabelText("Centimeters"), "300");
    await user.click(screen.getByRole("button", { name: "Save and continue" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Enter a valid height.");
    expect(saveDraft).not.toHaveBeenCalled();
    await user.clear(screen.getByLabelText("Centimeters"));
    await user.type(screen.getByLabelText("Centimeters"), "168");
    await user.click(screen.getByRole("button", { name: "Save and continue" }));
    expect(draft.basics.heightCm).toBe(168);
    expect(navigate).toHaveBeenCalled();
  });

  it("does not restore cleared imperial height when switching to centimeters", async () => {
    draft.basics.heightCm = 168;
    const user = userEvent.setup();
    render(<BasicsStep />);
    await user.selectOptions(screen.getByLabelText("Feet", { exact: true }), "");
    await user.selectOptions(screen.getByLabelText("Inches", { exact: true }), "");
    await user.click(screen.getByRole("button", { name: "cm" }));
    expect(screen.getByLabelText("Centimeters")).toHaveValue("");
    await user.click(screen.getByRole("button", { name: "Save and continue" }));
    expect(draft.basics.heightCm).toBeUndefined();
    expect(navigate).toHaveBeenCalled();
  });

  it("does not restore cleared metric height when switching to feet and inches", async () => {
    draft.basics.heightCm = 168;
    const user = userEvent.setup();
    render(<BasicsStep />);
    await user.click(screen.getByRole("button", { name: "cm" }));
    await user.clear(screen.getByLabelText("Centimeters"));
    await user.click(screen.getByRole("button", { name: "Feet and inches" }));
    expect(screen.getByLabelText("Feet", { exact: true })).toHaveValue("");
    expect(screen.getByLabelText("Inches", { exact: true })).toHaveValue("");
    await user.click(screen.getByRole("button", { name: "Save and continue" }));
    expect(draft.basics.heightCm).toBeUndefined();
    expect(navigate).toHaveBeenCalled();
  });
});
