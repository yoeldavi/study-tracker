# חיבור אתר קורס ללוח "קו הגמר"

הלוח והאתרים יושבים על אותה כתובת (`https://yoeldavi.github.io/…`), ולכן יש להם `localStorage` משותף. אין שרת ואין מפתחות.

## מה כבר מחובר

| אתר | מה נקרא אוטומטית | מה מסמנים ידנית בלוח |
|---|---|---|
| `Db-site` | חלקי הרצאות ותרגולים (`study:v1:db`), שאלות בקיאות שסומנו "יודע/ת" (`db-week1-trivia-v1`) | |
| `ecs-site` | שקפים שנצפו, חלקי תרגול, שאלות שנענו (`ecs.progress`) | |
| `spl-lab` | נושאים, תרגול, שאלות ומבחנים (`splLab:v1:*`) | |
| `High-Performance-Systems-Programming` | החלק הרחוק ביותר שהגעת אליו, כרטיסיות ידועות (`hpsp.*`) | |

## Algo Bootcamp (תוכנה במחשב, לא אתר)

`bridge/bridge.mjs` רץ על המחשב ומעביר ללוח את שמות השלבים ואת מזהי הפריטים שדורגו. הוא קורא בלבד, לא מעביר הערות, תשובות או מפתחות, ועונה רק ללוח ב-`yoeldavi.github.io`. מפעילים עם `bridge/start-bridge.cmd` (צריך Node.js), ואז לוחצים בלוח על "חיבור התוכנה". כשהמחבר כבוי, הלוח מציג את המידע האחרון שנקרא.

כשהתוכנה תהפוך לאתר תחת אותו חשבון: להחליף ברשומה `algo` שב-`js/sites.js` את `local` ו-`app` ב-`repo`, ושהאתר יכתוב ל-`study:v1:algo` ויפרסם `study-manifest.json`.

## הרצאות חדשות

הרצאה חדשה שעולה לאתר באותו מבנה נתונים מתגלה בסריקה הבאה. אל תשנו מזהים של שאלות ונושאים קיימים, כי ההתקדמות שמורה לפיהם.

## להעביר לצ'אט שעובד על אתר קורס

> האתר מחובר ללוח למידה שקורא התקדמות מ-localStorage. בכל פעם שהסטודנט מסיים חלק, עדכן את המפתח `study:v1:<courseId>` באובייקט JSON אחד:
> `{ "<מספר הרצאה>.<מזהה יחידה>": [רשימת מזהי החלקים שהושלמו] }`
> (אפשר גם מספר במקום רשימה). אל תמחק ערכים קיימים. מזהי הקורסים: `db`, `ecs`, `spl`, `hpsp`.

ב-`Db-site` מזהי היחידות הם `learn.p1`, `learn.p2`, `tut` ו-`practice`. לדוגמה:

```js
function studyDone(course, unit, partId) {
  const key = 'study:v1:' + course;
  const all = JSON.parse(localStorage.getItem(key) || '{}');
  all[unit] = [...new Set([...(all[unit] || []), partId])];
  localStorage.setItem(key, JSON.stringify(all));
}
studyDone('db', '3.learn.p1', 'join'); // הרצאה 3, מצגת 1, החלק "join" הושלם
```

## אתר חדש לגמרי

1. מוסיפים בשורש הריפו `study-manifest.json`:

```json
{ "lectures": [
  { "n": 1, "title": "מבוא", "ready": true, "units": [
    { "id": "learn", "kind": "learn", "label": "הרצאה", "total": 8 },
    { "id": "practice", "kind": "practice", "label": "שאלות", "total": 20 } ] },
  { "n": 2, "title": "נושא שעוד לא עלה", "ready": false, "units": [] } ] }
```

`kind` הוא `learn`, `tut` או `practice`.

2. מוסיפים אותו לרשימה `COURSES` שבראש `js/sites.js`, עם `id` קבוע, שם הריפו, צבע ותאריך מבחן. האתר כותב התקדמות ל-`study:v1:<id>`.

אפשר גם להוסיף קורס ממסך ההגדרות, בלי קוד. אז ההרצאות נקראות מה-manifest וההתקדמות מסומנת ידנית.
