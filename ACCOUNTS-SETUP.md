# Turning on accounts and your creator dashboard

Everything is already built into Theo AI. It stays **off** until you do these steps once (about 15 minutes).
Until then, the app works exactly as before, with the passcode.

Everything here is **free** (Supabase free plan).

---

## Step 1: Create your free Supabase project

1. Open **https://supabase.com** and click **Start your project**.
2. Sign in with your **GitHub** account (the one that has the Theo AI code).
3. Click **New project**:
   - **Name:** `theo-ai`
   - **Database password:** click *Generate*, then **save it somewhere safe**. (You will rarely need it.)
   - **Region:** **Mumbai** (closest to Kerala and Bangalore)
   - **Plan:** Free
4. Click **Create new project** and wait about 2 minutes.

## Step 2: Create the database (one paste)

1. On the left, click **SQL Editor**, then **New query**.
2. Open the file `supabase/setup.sql` (in the Theo AI folder), select everything, copy, and paste it in.
3. Click **Run**. You should see "Success".

## Step 3: Email settings

1. On the left, click **Authentication**, then **URL Configuration**.
   - **Site URL:** `https://jobinantony76059-rgb.github.io/theology-assistant/`
   - Under **Redirect URLs**, click *Add URL* and add both:
     `https://jobinantony76059-rgb.github.io/theology-assistant/` and
     `https://jobinantony76059-rgb.github.io/theology-assistant/admin.html`
   - Click **Save**. (This makes "Forgot password?" emails open the right page, also from the phone.)
2. Click **Sign In / Providers**, then **Email**. Turn **off** "Confirm email" and click **Save**.
   (Then people can start using the app straight after creating an account.)

> The free plan sends only a few emails per hour (used for "Forgot password"). That is enough for a seminary.

## Step 4: Send me two values

1. Click the **gear (Project Settings)** at the bottom left, then **API Keys** (or **Data API**).
2. Copy the **Project URL** (it looks like `https://abcdxyz.supabase.co`).
3. Copy the **publishable** key (starts with `sb_publishable_`) or, on older screens, the **anon public** key.
4. Paste both to Claude in the chat.

These two are safe to share and to put in the app: the database rules decide what anyone can do.
**Never** send the `service_role` / `secret` key, or the database password, to anyone.

Claude puts them in `src/config.ts`, builds the new APK and laptop app, and the sign-in screen appears.

## Step 5: Make yourself the creator (admin)

1. Open the Theo AI app (phone, laptop or website) and tap **Create an account** with your own email.
2. In Supabase, open **SQL Editor → New query** and paste these two lines, with your email in place of `YOUR-EMAIL`:

   ```sql
   insert into public.admins select id from auth.users where email = 'YOUR-EMAIL' on conflict do nothing;
   update public.profiles set approved = true where email = 'YOUR-EMAIL';
   ```
3. Click **Run**.

## Your dashboard

Open: **https://jobinantony76059-rgb.github.io/theology-assistant/admin.html** and sign in with your account.

| Tab | What you can do |
|---|---|
| **Overview** | Number of people, who used the app this week, questions per day, app versions in use |
| **People** | Everyone with an account; approve or block, set their institution |
| **Institutions** | Add a seminary (e.g. Dharmaram) and get its **join code** to give them |
| **Announcements** | Send a message to everyone or to one institution (shows on the app's welcome screen) |
| **Church calendar** | Turn the daily feast-day alert on or off, choose Syro-Malabar, Latin or both (for everyone or one institution), and add special days such as a college feast |
| **AI keys** | Share a free AI key, so students don't need their own |
| **Files** | Upload PDFs or notes for one institution; students add them in *Tools → My files* |
| **Updates** | Tell everyone a new version is ready (their app shows an **Update** button) |

**Privacy (as you chose):** private chats, teacher chats and AI conversations are never sent to the server,
so they cannot be seen in the dashboard, not even by you. Only accounts, numbers and what you publish are stored.

## How students join

1. They install the app, tap **Create an account** and choose **Personal** (own study, own AI key) or **College / institution** (asks for the code).
2. They type the **institution code** you gave their seminary. A correct code approves them straight away.
   (Without a code, you can approve them in **People**. Unticking someone there blocks them, even if they know the code.)
3. Their own password protects their app. "Forgot password?" sends them a reset email.

Br. Sonu: when he creates his account with his full name (including Padinyaredath), the app keeps his personal profile as before.
Everyone else is greeted by their own name (and sisters are addressed as "her").

## Publishing an update

1. After Claude pushes a new version, GitHub builds it and publishes the downloads automatically (about 8 minutes).
2. In the dashboard, open **Updates**. The newest version and its download links are filled in for you.
3. Write a line about what's new and click **Publish update**.
4. The next time people open the phone or laptop app, they see **"A new version is ready" → Update**.

## Good to know (free plan)

- A free Supabase project **pauses after about a week with no use at all**. If that ever happens, open supabase.com and
  click **Restore project**. While it is paused, people who are already signed in can keep using the app.
- Free limits: 500 MB database (plenty), 1 GB of files, 50 MB per file.
- Only upload paid books or notes if the institution has given permission.
