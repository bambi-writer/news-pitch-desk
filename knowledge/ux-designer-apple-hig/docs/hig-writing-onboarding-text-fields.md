# HIG: writing, onboarding and text fields (for Diamond)

Sources (retrieved 2026-12-12):
- https://developer.apple.com/design/human-interface-guidelines/writing
- https://developer.apple.com/design/human-interface-guidelines/onboarding
- https://developer.apple.com/design/human-interface-guidelines/text-fields

## Writing
- Decide the app's **voice**, then vary the **tone** by context: serious for errors, light for success.
- **Be clear.** Use fewer words and read the text aloud. Write for everyone: plain language, no jargon, no gendered terms.
- Put the most important information first on each screen.
- **Be action oriented.** Buttons and links almost always start with a verb.
- Build consistent language patterns, such as the same step labels through a multi-step flow. Pick one capitalisation style and keep it (sentence case reads less formal).
- Use possessive pronouns sparingly: "Favorites", not "Your Favorites".
- **Empty states** should give a clear next step.
- **Error messages:**
  - Put them next to the problem.
  - Don't blame the person.
  - Say how to fix it.
- Settings labels: describe what the setting does when it is on. Link straight to the setting instead of describing where it is.
- Show hints in text fields for the expected format.

## Onboarding
- Make it fast, fun and **optional**. Teach by doing, and prefer context-specific tips to one long tour.
- Postpone nonessential setup and give sensible defaults.
- Ask for permissions only when the reason is clear, ideally in context.

## Text fields
- Use them for short input; use a text view for long text.
- Placeholder text disappears when typing starts, so **don't rely on it as the label**.
- Use secure fields for passwords. Size each field to the expected input and stack fields vertically with even spacing.
- Keep tab and focus order logical. Validate at a sensible moment, and show the right keyboard type (email, URL, number).
- Offer a Clear button on iOS.

## For News Pitch Desk
- **Verb-first, at most 2-word buttons:** Draft pitch, Open Mail, Approve, Upload experts.
- **Empty Today screen:** "No strong angles yet. Next check at 2:30 PM."
- **First run:** offer upload experts, then pick beats, then optional digest settings. Every step can be skipped and found again in Settings.
- **Notifications:** ask only after the owner taps "Get alerts", never on launch.
- **Login field:** a visible "Password" label, `type=password`, `autocomplete=current-password`, and paste allowed. Allowing paste is required by WCAG 2.2 3.3.8.
