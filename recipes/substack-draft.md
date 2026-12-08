# Recipe: put a post into Substack as a draft

Not yet run end to end through Tandem. First run: watch it.

Goal: a saved draft with the title, body, images and video in place. **Never click
Continue, Publish, Send or Schedule.** Tandem asks the user before any of those on
substack.com; that prompt should never appear in this job. If it does, you pressed the wrong
thing: stop and say so.

You need from the user: the title, the subtitle if any, the body (plain text or HTML), and
the full paths of any images or video. Files must be in a folder Tandem may upload from
(`tandem allow-upload <folder>`, or put them in the Tandem outbox).

1. `check_sign_in` for Substack. Hand over and wait if it needs a sign-in.
2. Open `https://<publication>.substack.com/publish/post?type=newsletter` (ask the user for
   the publication's address if you do not have it). The draft saves itself as you go.
3. Title: the field is `textarea#post-title`; find it in the snapshot and use `type`.
   Subtitle the same way if there is one.
4. Body: the editor is a rich editor (ProseMirror). Use `paste` with the text and, where you
   have it, the `html` version, so headings, lists and links survive. Paste section by
   section for a long post, and `read` the editor after each paste to confirm it landed.
5. Images: put the cursor where the image goes and use the editor's image button with
   `upload_file` (give it the ref of the button; Tandem catches the file picker). Wait with
   `wait_for` until the upload text is gone.
6. Video: the button labelled "Insert video", then `upload_file` on it. A video takes
   minutes: `wait_for` with `text_gone` on the uploading text, repeated as needed.
7. Check: `wait_for` the "Saved" indicator, then `history` reload and `snapshot` to confirm
   the title, the first and last paragraphs, and each image and video are still there.
8. Report the draft's address, what was put in, and anything that did not land.

Do not open the post settings, the audience picker, or the send-test-email control.
