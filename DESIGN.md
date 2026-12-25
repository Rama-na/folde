# ReadyPDF: design language

## The idea

A measuring tape, a sheet of paper, and ink.

The product measures things and tells the truth about them, so it looks like the tool that
does that. The limit is a figure as large as the screen allows. Under it is a tape you pull
to choose another one. A finished file is laid against the same tape, and you can see that it
stops short of the line.

People arrive stressed: a form closes tonight, or an email has bounced for the third time.
The feeling to aim for is **calm, exact and quick**. Nothing here is clever, and nothing
competes with the number.

## Colour

All of it is in `app/globals.css`. Four meanings, and no colour without one.

| Token | Light | Dark | Means |
|---|---|---|---|
| `tape` | `#ffd21f` | same | the limit, the measurement, and saving a file that was measured |
| `pass` | `#0a733a` | `#4fdc8b` | a size that has been **measured** and fits |
| `miss` | `#b3261e` | `#ff8f80` | a measured miss, a failure, a deletion |
| `ink` | `#10120f` | `#f2f4ee` | words, and every main action that is not saving |
| `soft` | `#575c54` | `#a6ac9f` | words that can be skipped |
| `canvas`, `surface`, `sunk`, `line` | greys | greys | the ground, fields, quiet buttons, hairlines |
| `pass-bar`, `miss-bar` | fixed | fixed | bars lying on the yellow, which stays yellow in both themes |

- **Green is never decoration.** It is not a brand colour, not a success toast, and not on a
  number that is still moving. If something is green, its bytes were counted.
- **Yellow is never a background for its own sake.** It is the tape, a gauge, or a Save button.
- Dark is set on `:root` in a media query and by `data-theme`. Never in a second `@theme`:
  Tailwind would apply it to everybody.

## Type

**Archivo**, one variable file, self-hosted and subset to Latin. One family does every job by
changing width: condensed at 75% for figures, 88% for headings, 100% for reading, 112% for the
wordmark. There is no second typeface and no monospace. Figures are tabular everywhere, so a
size that is being recounted does not shake.

- **The figure is the largest thing on any screen that has one**, and there is one per screen.
  `.figure-fit` sizes it by how many characters it has, so it never wraps and never overflows.
- Reading size is 16px. `.small` (14px) is for facts about something that has already been named.

## Shape

- 14px on controls, 22px on sheets, 3px on paper. Nothing else is rounded.
- Hairlines, not boxes. A list is rows with lines between them. A card is only for something
  that is chosen between (the two plans) or that has gone wrong.
- The only shadow belongs to paper, because paper is the only thing here that is an object.
- Pages of real documents are shown as paper, drawn from the file, wherever a file is mentioned
  and there is room.

## Layout

**Phone first, at 390px.** The main action is a full-width button at the bottom, under the thumb.
Three places: Fit, Tools, Files. Going deeper replaces the bottom tabs with that one action, so
there is never a choice of two bars.

**A desktop is not a wide phone.** From 1024px the work is on the left and the figure with its
action is on the right, staying put while the list scrolls. The tabs move into the header. Sheets
become dialogs. The page grid uses the whole width.

- The action bar is one element in two positions. Never render it twice.
- Fixed bars are opaque, sit flush with the edge, and never cover a control. `test:browser`
  asserts all three.
- Every control is at least 44px tall. Also asserted.

## Words

Short, plain, and about what happens to *their* file. "Choose files", not "Upload": nothing is
uploaded. A button says what it will do, with the number in it: "Fit under 200 KB", "Save all 4",
"Send 3 emails". An error says what happened and what to do next, in that order. No exclamation
marks, no jokes, no "oops", no em dashes in the interface.

Say when something leaves the device, on the screen where it happens, before it happens. That is
two places: sending an email, and making a link.

## Movement

Movement explains a change or it is not there.

| What moves | Why |
|---|---|
| The tape, under a finger or an arrow key | it is the control |
| A finished gauge running back from the old size to the new one | that is what happened to the file |
| A new screen arriving, in 200ms | it is somewhere else |
| A sheet rising from the bottom, or arriving on a desktop | it is on top, and it goes back down |
| A page following the finger that holds it | it is being moved |
| Buttons giving way slightly | they were pressed |

**A progress bar only moves for real progress.** It counts files finished, and pictures or pages
within the current one. If there is nothing to count, there is no bar.

With reduced motion asked for, everything lands at once and says the same thing. No information
exists only in a movement. There is no animation library.

## The states every screen has

Empty, working, partly done, refused, failed, done. Each has been looked at in both themes at
390, 768 and 1440. Two rules about the difficult ones:

- **Partly done leads with what is wrong**, then lists what is fine and can be saved now.
- **Not certain is its own state.** An email that went out with no answer is neither sent nor
  failed, and it is not shown in either colour.

## What was decided against

- A front page of tool tiles. Files or a limit come first. The tools are a list, one tap away.
- "Coming soon", in any form. What a build is not connected to does not appear in it.
- A tour, tooltips, or a banner that asks to install. Installing is one line in the menu.
- An illustration or a stock photograph anywhere.
- Asking for a sign-in before saying what it is for and what it costs.
