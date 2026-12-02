# Attendance Crow: product brief

## Student problem

Students often know their attendance percentage but cannot answer a practical question: “Can I miss this lecture or this whole day, and what happens if I do?” An overall percentage can hide a subject below its own requirement. Holidays, cancellations, and extra classes also change the number of real opportunities left.

## Why upload first

A first-time visitor sees one clear task: upload a timetable photo or PDF. The app extracts weekly periods locally, then asks the student to review and correct weekdays, times, and subjects before any calculation. This makes the timetable the shared reference for a specific lecture or day. Unreadable files get an explanation, retry, and manual entry; no sample data is substituted. One-time checks work without an account, while “Save this semester” explicitly stores data only in the current browser on the current device.

## Assumptions

- Attendance entered “through” a date is the official record up to that date. For an overall-only rule, one attended/held pair is enough. For subject rules, each subject has its own pair and target.
- Overall attendance is total attended divided by total held across subjects. Each scheduled period counts once. Holidays and cancelled periods are never held; half-days keep periods starting before noon.
- A what-if answer assumes the student attends every other scheduled period before the selected point. The attend and miss percentages are measured at that same point. Forecast recovery then assumes attendance at every later available period; the finish requirement is the minimum needed by the last teaching date.
- Photo OCR and PDF extraction may misread complex grid layouts, so review is required. Only English text is included in the first OCR model.

## First usability test

Ask five students with different college rules to upload a timetable, correct one extracted period, enter their current record, and preview missing a lecture and a whole day. Use a 75% case with 18/25 and 15 lectures left to check whether they understand 19/26 if attended versus 18/26 if missed. Then mark the date as a holiday and ask whether it created an absence. The central interview question is: **“Can the student explain what changes if they miss Wednesday?”** Observe whether they can find Undo, distinguish the official record from the preview, and explain which subject limits recovery under “Both.”
