import { describe, expect, it } from "vitest";
import {
  createRecommendationSchema,
  getRecommendationsQuerySchema,
  updateRecommendationStatusSchema,
} from "../validation/recommendation.validation";

describe("Recommendation Validation Schema", () => {
  it("menerima create recommendation valid", () => {
    const result = createRecommendationSchema.safeParse({
      title: "Designing Data-Intensive Applications",
      author: "Martin Kleppmann",
      publisher: "O'Reilly",
      reason: "Referensi mata kuliah",
    });

    expect(result.success).toBe(true);
  });

  it("menolak status update di luar approved/rejected", () => {
    const result = updateRecommendationStatusSchema.safeParse({
      status: "invalid_status",
    });

    expect(result.success).toBe(false);
  });

  it("menerima query recommendations status valid", () => {
    const result = getRecommendationsQuerySchema.safeParse({
      status: "approved",
    });

    expect(result.success).toBe(true);
  });

  it("menolak payload yang melebihi batas panjang kolom database (varchar 255)", () => {
    const tooLongTitle = "A".repeat(256);
    const result = createRecommendationSchema.safeParse({
      isbn: "970-980-980-979-8",
      title: tooLongTitle,
      author: "Martin Kleppmann",
      publisher: "O'Reilly",
      reason: "Referensi kuliah",
    });

    expect(result.success).toBe(false);
  });

  it("menolak payload XSS / tag HTML seperti <svg onload=alert(1)> pada title, author, publisher, dan reason", () => {
    const xss = "<svg onload=alert(1)>";
    expect(
      createRecommendationSchema.safeParse({
        title: xss.repeat(20),
        author: xss,
        publisher: xss,
        reason: xss,
      }).success
    ).toBe(false);

    expect(
      createRecommendationSchema.safeParse({
        title: "Clean Code",
        author: "Robert C. Martin",
        publisher: "Prentice Hall",
        reason: `Alasan ${xss}`,
      }).success
    ).toBe(false);
  });
});
