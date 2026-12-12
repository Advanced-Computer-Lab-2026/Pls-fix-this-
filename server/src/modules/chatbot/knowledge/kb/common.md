# Knowledge base: for every student

The assistant's knowledge base, split into common.md (every student), advising.md and normal.md.
Format of an entry (see docs/CHATBOT_IMPLEMENTATION.md, "Knowledge base"):

- "## Title", then the lines audience:, pages: and questions:, then the text.
- {{page:id}} becomes a link to that page (ids in knowledge/sitePages.js); {{NAME}} becomes a value
  from the code (knowledge/universityRules.js). Never write a path or a rule's number by hand.
- At most 300 words per entry. After editing, run: npm run chatbot:index

## What Advisely is

audience: both
pages: home
questions: what is this website; what can I do on Advisely; where do I start; what is the advising platform; eh el website da; ما هذا الموقع; what is the purpose of this site; el website da fayedto eh; الموقع ده بيعمل ايه; فايدة الموقع ده ايه
Advisely is the scheduling and advising website of the GUC Faculty of Media Engineering and Technology (MET), for the Computer Science (CSEN) and Digital Media Engineering and Technology (DMET) majors. Students see their weekly schedule and courses; normal students can swap groups; advising students also see their academic record, send scheduling preferences, follow requests and pay for extra credit hours. Advisors, coordinators and administrators use it to build and manage schedules. Everything is reached from the menu bar after signing in, starting at {{page:home}}.

## Using this assistant

audience: both
pages: home
questions: what can you do; can you pay for me; can you change my schedule; who are you; are you a real person; momken t3melly; هل يمكنك مساعدتي; can the assistant send a request or pay on my behalf; enta bot walla insan; هل انت انسان ولا برنامج; what kind of questions can I ask you; te2dar tesa3edni f eh; تقدر تساعدني في ايه; انت بتعمل ايه; can you do things for me; can you book or send something for me
This assistant answers questions about Advisely and your own studies. It can read your schedule, courses, requests, deadlines, the faculty's course catalogue and (for advising students) your grades, bills and wallet, and it explains how things work and where to find them. It can also prepare two things for you: a study-room booking, and (advising students) a message to your advisor. It shows them on a card under its answer, and nothing happens until you press the card's button and confirm. It cannot pay, swap, submit, withdraw, cancel or change anything else, and it cannot send requests to the coordinator. It tells you which page and button to use instead. Answers can be wrong: check important things on the page itself, and when in doubt ask the faculty administration (or your advisor, if you are an advising student).

## Logging in

audience: both
pages: home
questions: how do I log in; how do I sign up; I cannot log in; my account is deactivated; invalid email or password; mesh 3aref a3mel login; لا أستطيع تسجيل الدخول; the login page won't let me in; el login mesh rady; msh 3aref a-sign in; مش عارف اسجل دخول
Open the login page, enter your GUC student email (ending in @student.guc.edu.eg) and your password, and press "Log in". There is no sign-up: every account already exists. "Invalid email or password" means one of them is wrong; check the email and use "Forgot your password?" if needed. "Account is deactivated" means the administrator has turned the account off; only the faculty administration can turn it back on, so contact them.

## Resetting a forgotten password

audience: both
pages: home
questions: I forgot my password; how do I reset my password; I did not receive the code; the code expired; how do I change my password; nseet el password; نسيت كلمة المرور; OTP code; one-time code by email; I lost my password; nseet el pass; a3mel password gedid; نسيت الباسورد
On the login page press "Forgot your password?". The reset has three steps: Email, Code and New password. 1) Enter your GUC email and press "Send code". 2) A {{OTP_LENGTH}}-digit code is emailed to you; it works for {{OTP_TTL_MINUTES}} minutes and can be tried {{OTP_MAX_ATTEMPTS}} times. If it doesn't arrive, check spam, then press "Resend code" (possible every {{OTP_RESEND_SECONDS}} seconds). 3) Enter the new password twice and confirm, then log in with it. A new password needs at least {{PASSWORD_MIN_LENGTH}} characters with {{PASSWORD_RULES}}. There is no separate "change password" page: sign out and use "Forgot your password?".

## Signing out

audience: both
pages: home
questions: how do I log out; how do I sign out; a3mel logout ezay; تسجيل الخروج; how do I exit my account; a5rog mn el site; اطلع من الحساب ازاي
Open the account menu (your name, top right) and press "Sign out". This ends your session on that device and returns you to the login page.

## Your profile

audience: both
pages: profile
questions: where is my profile; where is my student ID; what is my academic standing; what is my student type; how do I change my details; fein el profile; أين ملفي الشخصي; where are my personal details; fein el bayanat bta3ti; بياناتي فين; رقم الطالب بتاعي
Open the account menu (your name, top right) and choose Profile ({{page:profile}}). It shows your name, GUC email, student ID (like 64-12345), student type (normal or advising), major, current semester, academic standing (good standing or probation) and schedule status. Advising students also see their assigned advisor, and a temporary advisor while theirs is on sick leave. Nothing on the profile can be edited by students; if something is wrong, contact the faculty administration (or your advisor, if you are an advising student).

## Notifications

audience: both
pages: notifications
questions: where are my notifications; how do I mark a notification as read; why did I get a notification; the bell number; el notifications fein; أين الإشعارات; how do I see my alerts; fi 7aga gedida; الإشعارات بتاعتي; فيه إشعارات جديدة
The bell icon at the top right opens {{page:notifications}}; the number on it counts the unread ones. Notifications are listed newest first. Opening one shows it in full and marks it read; "Mark as read" and "Mark all as read" do it without opening. You are notified, for example, when your schedule is ready or processed, when a swap or a request is decided, and about payments and refunds. Notifications never name another student.

## The home page, dates and deadlines

audience: both
pages: home, coming-up
questions: when is the deadline; what are the term dates; what week is it; what do I have today; when does the term start; emta akher ma3ad; emta el deadline; متى الموعد النهائي; important dates this term; el ma3ad el gay emta; التواريخ المهمة; الديدلاين الجاي امتى; how many weeks does the semester have; el term kam esbo3; الترم كام أسبوع
{{page:home}} is where you land after signing in. It shows the current term and where teaching is: the current teaching week out of the term's teaching weeks, or when teaching starts. Below are Today's schedule (your classes today) and Coming up, the next important dates: registration, the advising deadline, the swap deadline, the start and end of teaching and the end of the term. "View all" opens {{page:coming-up}}, a timeline of every date still ahead in this term and the next; the term's name opens a page with all of its dates. Each term's deadlines are set by the administration.

## Dark mode

audience: both
pages: home
questions: dark mode; night mode; change the theme; the screen is too bright; el dark mode; el site minawar awy; nour el shasha 3ali; الوضع الليلي; turn the website dark; el mode el dalma; اغير لون الموقع
Open the account menu (your name, top right) and switch "Dark mode" on or off. The choice is remembered on that device.

## Normal and advising students

audience: both
pages: profile
questions: what is the difference between a normal and an advising student; am I an advising student; what does advising student mean; why do I have a different menu; ana normal walla advising; why do other students see different pages in the menu; difference between student types; leh el menu bta3i mo5talef; anwa3 el talaba; الفرق بين الطالب العادي وطالب الإرشاد
A normal student is assigned to a standard schedule group and gets the same timetable as the rest of that group; normal students can swap their whole group with another student. An advising student is a student whose situation (for example probation, failed or unattended courses, an undeclared major or a transfer) needs a personal schedule: a faculty advisor builds it course by course. Advising students see extra pages: academic history, transcript, preferences, finances, requests and graduation plan. Your type is on {{page:profile}} under "Student type". Being an advising student is not a punishment.

## Your weekly schedule

audience: both
pages: schedule
questions: where is my timetable; how do I see my schedule; where are my lectures; which room is my tutorial in; what do I have tomorrow; fein el schedule; el gadwal bta3y fein; أين جدولي; جدول المحاضرات والسكاشن; مواعيد المحاضرات; my weekly classes; el gadwal bta3 el esbo3; el lecture fi anhy 2a3a; جدولي الأسبوعي; المحاضرة في أنهي قاعة
Open {{page:schedule}} from the menu bar. It shows your week: each class with its course code and name, type (lecture, tutorial or lab), day, time and room, and your days off. A normal student sees the schedule of their group once the coordinator has assigned one. An advising student sees their schedule only from the moment the advisor marks it "Ready for Student Review", and keeps seeing the final (processed) one afterwards.

## Your courses and credit hours

audience: both
pages: my-courses, schedule
questions: how many credit hours am I taking; which courses am I registered in; what is my tutorial group for a course; course details; kam credit hour; المواد المسجلة; el mawad elly msagel feha; kam course 3andy; list of my registered courses; el mawad elly ana fiha; kam credit hour 3alaya; عدد الساعات المسجلة
Open {{page:my-courses}} from the menu bar. It lists every course you are registered in with its credit hours, and your total at the top. Pick a course to see its lecture, tutorial and lab with their days, times, rooms and groups.

## The course catalogue

audience: both
pages: my-courses
questions: what are all the courses in the university; list every course; course catalogue; which courses does the faculty offer; show me all courses; what are the prerequisites of a course; which electives are there; kol el courses eh; ايه كل المواد اللي في الجامعة; ما هي كل المقررات; all courses offered by the faculty; kol el mawad fel kolleya; el electives eh; كل مواد الكلية; المواد الاختيارية
Advisely has no catalogue page for students, but this assistant can look up the faculty's course catalogue for you: every course with its credit hours, its type (core, elective or humanities), the majors and semesters it is recommended for, the seasons it is offered in and its prerequisites. Ask, for example, "Which DMET courses are in semester 5?" or "What are the prerequisites of CSEN 701?". The catalogue doesn't say whether a course runs this term or has free seats. {{page:my-courses}} lists the courses you are registered in this term. Advising students also see the courses they still have to take on Academic history.

## Downloading or printing your schedule

audience: both
pages: schedule
questions: how do I download my schedule; can I print my timetable; schedule PDF; a7ammel el schedule; طباعة الجدول; save my timetable as PDF; atba3 el gadwal; a7ammel el gadwal PDF; تحميل الجدول PDF
On {{page:schedule}}, press "Download PDF" to save your schedule as a file, or "Print" to print it.

## Syncing your schedule with Google Calendar

audience: both
pages: schedule
questions: how do I add my schedule to Google Calendar; calendar sync; export schedule to my phone; Outlook calendar; Apple calendar; iPhone calendar; ezay a7ot el schedule 3al mobile; add classes to my Google calendar; a-sync el gadwal m3 google; a7ot el mawa3eed 3al calendar; ربط الجدول بالتقويم; اضيف الجدول للموبايل
On {{page:schedule}}, once your schedule is final (Processed), press "Sync with Google Calendar". The first time, sign in on Google's own page and allow access; Advisely never sees your Google password. Your classes are added as weekly events for the whole teaching period, with the course, type, time and room. "Disconnect" unlinks your Google account. Only Google Calendar is supported (not Outlook or Apple Calendar). Your phone's calendar app can show it once your Google account is added to the phone.

## Grades and the GPA scale

audience: both
pages: home
questions: what does my GPA mean; is my GPA good; what is the grading scale; what does F FF FA mean; is a lower GPA better; el GPA bta3y kwayes; ما معنى المعدل; المعدل بتاعي كويس؟; هل المعدل الأقل أحسن; how does the German grading scale work; el GPA el kwayes kam; nezam el daragat; نظام الدرجات الألماني; المعدل الأقل أحسن ليه
GUC uses the German grading scale: {{BEST_GRADE}} is the best grade, {{LOWEST_PASS}} is the lowest pass and {{FAIL_GRADE}} is a fail, so a LOWER GPA is BETTER. F and FF are failed grades (FF: failed the final exam); FA means failed because of absence. A cumulative GPA of {{PROBATION_GPA}} or higher means academic probation. Advising students see their GPA and grades on {{page:academic-history}} and {{page:transcript}}.

## Academic probation

audience: both
pages: profile
questions: what is probation; what GPA puts me on probation; what happens if I am on probation; can I take extra hours on probation; ya3ni eh probation; ما هو الإنذار الأكاديمي; what does probation mean; ya3ni eh enzar akademi; el probation bey7sal emta; شروط الإنذار الأكاديمي
A student is on academic probation when their cumulative GPA is {{PROBATION_GPA}} or higher (on the German scale, higher is worse). A student on probation becomes an advising student, gets {{PROBATION_REDUCTION_PERCENT}}% fewer credit hours than the standard allowance (rounded up, so {{ALLOWANCE_SEM_3_4}} becomes {{PROBATION_ALLOWANCE_SEM_3_4}}) and cannot get extra hours. After {{WARNING_AFTER_SEMESTERS}} probation semesters in a row the student gets a warning email. Your standing is on {{page:profile}}.

## Who to contact for help

audience: both
pages: profile
questions: who do I ask; how do I contact the coordinator; who can help me with my schedule; who do I call; a kalem meen; بمن أتصل; مين المسؤول اللي اكلمه; اتواصل مع مين; who can help me with a problem; a3ml eh law 3andy moshkla; meen el mas2ool; مين يساعدني; اتصل بمين
Advising students: for courses, credit hours, mandatory courses, extra hours, the bachelor project or the graduation plan, contact your assigned advisor on the Messages page (the speech-bubble icon beside the notifications bell) or by email (name and email on {{page:profile}}). The coordinator decides removals, extra hours, exit exams and graduation plans, but students reach the coordinator through their advisor. Normal students: for your schedule group, contact the faculty coordinator or administration. Everyone: for login problems or a deactivated account, contact the faculty administration. Advisely has no chat with the coordinator or the administration.

## Booking a study room

audience: both
pages: study-rooms, my-room-bookings
questions: how do I book a room; book a study room; is there a free room now; where can I study between lectures; book a room for my group; can you book a room for me; how do I cancel my room booking; leave a room booking; a7gez 2a3a ezay; 3ayez a7gez o2da nezaker feha; fe 2a3a fadya delwa2ty; ezay a7gez room lel group; e7gezly 2a3a; el8y el 7agz; احجز قاعة ازاي; عايز احجز قاعة مذاكرة; في قاعة فاضية; حجز قاعة للمذاكرة مع صحابي; احجزلي قاعة; الغي حجز القاعة
On {{page:study-rooms}} you book an empty room of buildings C and D for one slot of a day, at most {{ROOM_DAYS_AHEAD}} days ahead and never on a Friday. Pick the day and the slot, filter by building, part or floor, and click a free room (a room with a class, a staff room or a room someone booked can't be picked). To book for a group, press "Add a classmate" and type each classmate's student ID (up to {{ROOM_GROUP_SIZE}} students with you), then press "Book for N students". Everyone in the group gets a confirmation email and a reminder about {{ROOM_REMINDER_MINUTES}} minutes before. You can have at most {{ROOM_BOOKINGS_PER_DAY}} bookings a day and one room per slot. If a class is later scheduled in the room, the class comes first and the booking is cancelled with an email. {{page:my-room-bookings}} lists your bookings: "Cancel booking" if you booked it, "Leave" if a classmate did. This assistant can also find a free room and prepare the booking: it shows a card with a "Book this room" button, and nothing is booked until you press it and confirm.
