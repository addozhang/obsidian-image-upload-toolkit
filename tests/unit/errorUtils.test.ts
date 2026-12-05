import {describe, expect, it} from "vitest";
import {errorMessage} from "../../src/uploader/errorUtils";
import ApiError from "../../src/uploader/apiError";

describe("errorMessage", () => {
    it("returns message from Error and subclasses", () => {
        expect(errorMessage(new Error("boom"))).toBe("boom");
        expect(errorMessage(new ApiError("api failed"))).toBe("api failed");
    });

    it("returns string throws directly", () => {
        expect(errorMessage("plain failure")).toBe("plain failure");
    });

    it("extracts message or error field from plain objects", () => {
        expect(errorMessage({message: "object message"})).toBe("object message");
        expect(errorMessage({error: "object error"})).toBe("object error");
        expect(errorMessage({message: "preferred", error: "secondary"})).toBe("preferred");
    });

    it("falls back to Unknown error for unsupported values", () => {
        expect(errorMessage(null)).toBe("Unknown error");
        expect(errorMessage(undefined)).toBe("Unknown error");
        expect(errorMessage(42)).toBe("Unknown error");
        expect(errorMessage({})).toBe("Unknown error");
        expect(errorMessage({message: 123})).toBe("Unknown error");
    });
});
