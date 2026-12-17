import { expect, test } from "bun:test";
import { friendlyError as f } from "../src/lib/friendly-error";
test("friendly", () => {
  expect(f(new Error("Invalid login credentials"))).toContain("don't match");
  expect(f(new Error("TypeError: Failed to fetch"))).toContain("connection");
  expect(f(new Error('new row violates row-level security policy for table "cc_tasks"'))).toContain(
    "permission",
  );
  expect(f(new Error("Only the leave reviewers can approve or decline leave"))).toBe(
    "Only the leave reviewers can approve or decline leave",
  );
  expect(f(new Error("This request has changed or already been reviewed"))).toBe(
    "This request has changed or already been reviewed",
  );
  expect(f(new Error('column "foo" does not exist'))).toBe("Something went wrong. Try again.");
  expect(f(new Error("Give it a title."))).toBe("Give it a title.");
  expect(f(new Error("Email rate limit exceeded"))).toContain("Too many");
});
