This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Personas and script analysis

Set `OPENAI_API_KEY` in your server environment (for example, in `.env.local`).
`OPENAI_MODEL` defaults to `gpt-5`. Generation and analysis send text to OpenAI
through the server. Writing and exporting a local draft do not need an API key.

- **Generate personas** calls `POST /api/personas` with `{ count, seed, hints? }`.
  The editor requests five profiles and receives `{ personas }`.
- **Analyze** calls `POST /api/analyze` with `{ text, personas }`. The response
  contains `lines` with one-based line numbers and offsets, and `analyses` with
  each persona's overall feedback and individual annotations. An empty persona
  list uses a neutral reader.
- Selecting a comment in the side panel focuses its line. Repeating an analysis
  or clearing highlights preserves inline styles, lists and page breaks.
- **Save as PDF** exports A4 pages with 10 mm margins. Explicit page breaks
  start new sheets, including blank pages. Longer sections flow onto additional
  sheets. PDFs contain rendered images, so text is not selectable.

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.

## Local drafts

The editor keeps one replaceable autosave per script in this browser’s local
storage and preserves older messages. It saves after one second of inactivity,
when the tab becomes hidden, on page exit and before changing scripts. Each
tab remembers the selected script across reloads using session storage.
If that selection is unavailable the most recently edited script opens.

On narrower screens, use **Open scripts** to create, choose or rename a
document. Confirm a new title with Enter. Press Escape to dismiss a side panel.
**Open personas** shows reader profiles. The formatting bar scrolls horizontally
on phones. Deleting multiple scripts writes the new list in one operation.

If saving fails, keep the page open and copy your text before leaving it.
After checking browser storage permissions and free space, use **Retry**.
If another tab has already changed or deleted the script, **Save a copy**
keeps your local text, formatting, page breaks and available profiles in a
separate document. Comments stay attached to the original. The same action
can recover text from a script with damaged profiles without changing that
stored record. A damaged history may still require manual recovery.

Browser storage is local to this site and browser profile. It does not provide
cross-device sync or atomic locking between tabs that save simultaneously.
Keep important text backed up separately. Editing the text, changing personas
or opening a script cancels the current whole-script analysis. A late response
cannot replace the active draft.

Run the offline storage, analysis and PDF pagination tests with Node.js 24 using
`node --test tests/storage.test.mjs`. They use in-memory fixtures.

To check the editor with a sample script, type a line with a bold word, add a
page and repeat the line. Export and verify that the PDF contains two sheets.
After analysis, select the first comment, clear the highlights and reload the
saved draft. Both copies of the line, the bold text and the page break should
still be present. Use a simulated analysis response for an offline check.
