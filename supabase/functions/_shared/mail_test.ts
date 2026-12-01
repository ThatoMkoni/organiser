// Run: deno test supabase/functions/_shared/mail_test.ts
import { assertEquals } from "jsr:@std/assert@1";
import { classify } from "./mail.ts";

const apps = [{ id: "graphcore", company: "Graphcore", stage: "submitted" }];
const mail = (subject: string, body: string) =>
  ({ id: "test0001", from: "students@graphcore.ai", name: "Graphcore", subject, date: "2026-12-01T09:06:52Z", body });

Deno.test("passed first review is not mistaken for an assessment centre invite", () => {
  const e = classify(mail(
    "Your Graphcore application for Graduate Software Engineer, Drivers and Utilities 2027 has moved to the next stage",
    "Thank you again for your application for the Graduate Software Engineer, Drivers and Utilities 2027 position at Graphcore.\n\n" +
      "Applications have now closed, and we’re pleased to let you know that your application has passed our Talent team’s initial review and has now bee passed onto the hiring team. " +
      "We’ll be in touch as soon as we have an update.\n\nIf you move forward, we’ll invite you to a technical assessment or an interview, depending on the role. " +
      "If you reach the final stage, we’ll invite you to an in-person assessment in early spring.\n\n" +
      "If another recruitment process is moving more quickly or you have an offer deadline coming up, please let us know.",
  ), apps);
  assertEquals([e?.kind, e?.label, e?.appId], ["review", "Passed first review", "graphcore"]);
});

Deno.test("a real invite that mentions the review still counts as the invite", () => {
  const e = classify(mail(
    "Next steps",
    "Your application has passed our initial review. Please complete the online assessment within 5 days.",
  ), apps);
  assertEquals(e?.kind, "test");
});
