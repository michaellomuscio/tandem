# Recipe: upload a video to YouTube as Private

Not yet run end to end through Tandem. First run: watch it.

Goal: the video uploaded with its title and description, visibility **Private**, and the
link reported. Never make a video Public or Unlisted on your own judgment: only when the
user asked for that in so many words.

You need from the user: the full path of the video file, the title, the description, and
the visibility if it is not Private. The file must be in a folder Tandem may upload from.

1. `check_sign_in` for YouTube Studio. Hand over and wait if it needs a sign-in. Google may
   ask for a second check on a new browser; that is the user's to do.
2. Open `https://studio.youtube.com`. Press **Create**, then **Upload videos**.
3. `upload_file` on the **Select files** button with the video path.
4. Details step: `type` the title (replace the file name that is pre-filled) and `paste` the
   description. "Made for kids": choose **No, it's not made for kids** unless told otherwise.
5. Press **Next** through the Video elements and Checks steps. Do not add end screens or
   cards unless asked. If Checks reports a copyright or other issue, stop and report it.
6. Visibility step: select **Private**. Confirm in the snapshot that Private is the one
   selected before going on.
7. `wait_for` the upload and processing text to show it has finished uploading (processing
   in HD can continue afterwards). Then press **Save**. Tandem will ask the user to approve
   that click; wait with `wait_for_user` and make the same call again once approved.
8. Copy the video link from the dialog that follows, and report: the link, the title, the
   visibility as the page shows it, and anything Checks said.

Do not touch monetization, channel settings, or other videos.
