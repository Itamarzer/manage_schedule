# לוח תיאומים

אפליקציית PWA בעברית לניהול לוח תיאומים משותף עם התחברות בקישור אימייל, Supabase לשמירת נתונים, ופריסה חינמית ל-GitHub Pages.

## מה יש באפליקציה

- לוח חודשי משותף בעברית ובכיוון RTL.
- שלוש קטגוריות: `אירוח בשישי`, `התלוות לבית חולים`, `ביקור ביום אקראי בשבוע`.
- כל משתמש רואה את כל התיאומים.
- משתמש רגיל יכול לערוך או למחוק רק את התיאומים שלו.
- עורך ראשי יכול לערוך ולמחוק את כל התיאומים.
- Supabase חוסם חפיפה בין שעות ברמת מסד הנתונים.
- כל משתמש יכול להוריד לעצמו גיליון CSV של הלוח המשותף.

## הקמה ב-Supabase

1. צרו פרויקט חינמי ב-Supabase.
2. פתחו את SQL Editor.
3. הריצו את הקובץ `supabase/migrations/20260717000000_initial_schema.sql`.
4. עברו אל Authentication > URL Configuration.
5. הוסיפו Redirect URL:

```text
https://itamarzer.github.io/manage_schedule/
```

6. אחרי שהמשתמש הראשי נכנס פעם אחת לאפליקציה, הפכו אותו לעורך ראשי:

```sql
update public.profiles
set role = 'admin'
where id in (
  select id
  from auth.users
  where email = 'your-email@example.com'
);
```

## הרצה מקומית

צרו קובץ `.env` לפי `.env.example`:

```text
VITE_SUPABASE_URL=https://your-project-ref.supabase.co
VITE_SUPABASE_ANON_KEY=your-public-anon-key
```

לאחר מכן:

```bash
pnpm install
pnpm run dev
```

## פריסה ל-GitHub Pages

במאגר GitHub צריך להגדיר שני Secrets:

```text
VITE_SUPABASE_URL
VITE_SUPABASE_ANON_KEY
```

לאחר מכן הפעילו GitHub Pages במצב GitHub Actions. כל push לענף `main` יבנה ויפרסם את האתר אל:

```text
https://itamarzer.github.io/manage_schedule/
```

תבנית ה-workflow נמצאת בקובץ `docs/github-pages-deploy.example.yml`. כדי להפעיל פריסה אוטומטית, העתיקו את התוכן שלה בממשק GitHub אל:

```text
.github/workflows/deploy.yml
```

היא נשמרת כקובץ דוגמה כי חלק מחיבורי OAuth לא יכולים ליצור קבצי workflow ישירות.

## הערת פרטיות

כל המשתמשים המחוברים רואים את כל התיאומים, כולל תיאור התיאום. אל תכתבו בתיאור מידע רפואי, פרטי או רגיש.
