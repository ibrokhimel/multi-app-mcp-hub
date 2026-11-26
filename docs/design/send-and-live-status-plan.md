# Sending and live status plan (2026-11-26)

Feedback: sending a message feels instant and flat. The message should travel up from the composer with spring physics, and "thinking" and "running tools" should be visible inside the chat from the moment of sending, not as a line under the page title.

## What happens today (the gaps)
1. The user bubble appears about 40 ms after Enter, in place, with no movement. The composer text vanishes and a bubble pops in elsewhere, so nothing links them.
2. The status ("Thinking", "Running x") lives in the page header. The chat itself is empty until the first answer text arrives.
3. The tool tree appears only when the first answer text arrives. When Claude calls tools before writing anything, the chat shows nothing for the whole time.
4. The model's reasoning is never shown.

## 1. The message travels up (spring)
- **Optimistic.** At Enter the composer measures its text, clears itself and hands the text and position to the chat. The bubble exists at once; it does not wait for the round trip to the main process. When the real message arrives it takes over the same element (same React key), so nothing pops or restarts.
- **FLIP with a real spring.** The bubble is laid out at its final place, then animated from the composer's text position with a spring (stiffness 300 to 340, damping about 27, a little overshoot, settles in roughly 450 ms). The spring is solved in closed form and sampled into Web Animations keyframes, so the movement runs on the compositor and needs no library. The bubble's background fades in over the first third, so the text appears to leave the composer and land in a bubble.
- **Order.** The conversation first scrolls to the bottom (sending means "show me the end"), then the bubble measures its final position and flies.
- **Instant feedback in the header and title.** A first message sets the page title at once.
- **Reduced motion.** No travel; a 100 ms fade.
- **Failure.** If sending is refused, the bubble goes away and the text returns to the composer (as today).

## 2. Live status inside the chat
One row at the end of the thread while a run is going, replacing the header line.

| State | Row |
|---|---|
| right after Enter, before anything arrives | spinner, "Thinking", seconds counter |
| a tool is running | spinner, "Running filesystem: read_file" |
| waiting for you | none: the approval card is the status |
| answer text is streaming | none: the caret is the status |

- The row slides in with a small spring and changes its text with a short cross-fade. The only loop is the spinner.
- The header keeps only the conversation title. Screen readers still hear the state through a visually hidden live region.

## 3. Tool tree from the first tool
The transcript creates the assistant turn when the first tool starts, not when the first text arrives. The tool tree is open and live from that moment, rows appear as tools start, and the text fills in below when it comes. No caret is shown while there is no text yet.

## 4. The model's reasoning, when it shares it
- Request the reasoning summary from the model (`thinking: { type: 'adaptive', display: 'summarized' }`). Models that do not think for a request send none, and the UI shows only the status row.
- A new core event `thinking` carries the streamed summary. The transcript stores it on the assistant turn with how long it took.
- The turn shows a **Reasoning** block above the tool tree: open and streaming while the model thinks (a few lines tall, newest line in view), folded to "Thought for 4 s" when done, click to read it again.
- The block is built for this app instead of reusing the demo reveal logic of the pasted component, which plays scripted sentences on a timer.

**Status: built on 2026-11-26.** One change from the plan: the flying bubble is a clone in a fixed layer above the window (the conversation scroll area would clip it near the composer), and the real bubble is revealed when the clone lands.

**Fixes after hand testing (2026-11-26).**
- *The message animated twice.* The optimistic bubble was rendered outside the `messages.map` array, so when the stored copy arrived React mounted a new element under the same key in a different list, and the flight ran again. Both now live in one array, and a sent message keeps its key after the optimistic state is cleared, so it is never remounted.
- *Straight diagonal path.* The flight now moves sideways first and then up: the x spring (stiffness 420, damping 34) starts at once, the y spring (320, 27) starts 130 ms later, which bends the path into an L with a round corner. It is driven frame by frame (requestAnimationFrame, closed-form spring) and reads the target every frame, so it lands exactly on the bubble even if the conversation scrolls during the flight.
- *Status row blinking.* Between the stored message arriving and the run starting, the "Thinking" row could disappear for a frame and pop in again; it now stays.

## Out of scope
Showing hidden or raw reasoning (only the summary the model chooses to share), sound, per-token animation of the answer text.

## Verification
- Unit tests: `thinking` events from the stream, reasoning stored and timed in the transcript order, the placeholder turn on the first tool.
- Smoke run: the driver types and sends through the real UI and captures frames at about 70, 160, 320 and 900 ms. The first frames must show the bubble between the composer and its place, and the later ones "Thinking" in the chat. The main run's `02-working` frame must show the open tool tree and the status row in the chat.
- Edge checks: a model that sends no reasoning, a run that is cancelled during thinking, sending while scrolled far up, switching conversation mid-flight.
