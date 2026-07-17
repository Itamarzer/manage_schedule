import { CSSProperties, FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import FullCalendar from '@fullcalendar/react';
import dayGridPlugin from '@fullcalendar/daygrid';
import interactionPlugin from '@fullcalendar/interaction';
import heLocale from '@fullcalendar/core/locales/he';
import type { DateClickArg } from '@fullcalendar/interaction';
import type { EventClickArg, EventContentArg } from '@fullcalendar/core';
import type { Session } from '@supabase/supabase-js';
import {
  CalendarDays,
  ChartNoAxesColumnIncreasing,
  Check,
  Clock,
  Download,
  Edit3,
  Eye,
  Loader2,
  LogOut,
  Mail,
  Plus,
  RefreshCw,
  Save,
  ShieldCheck,
  Trash2,
  UserRound,
  X,
} from 'lucide-react';
import {
  CATEGORIES,
  CATEGORY_IDS,
  CategoryId,
  TIME_ZONE,
  dateInputInIsrael,
  formatHebrewDate,
  formatSlotRange,
  numericDateInIsrael,
  overlaps,
  slotDateInIsrael,
  timeInputInIsrael,
  toUtcIso,
  todayInIsrael,
} from './lib/schedule';
import {
  ProfileRow,
  ScheduleSlot,
  getRedirectUrl,
  isSupabaseConfigured,
  supabase,
} from './lib/supabase';

type CategoryFilter = CategoryId | 'all';

type SlotForm = {
  category: CategoryId;
  date: string;
  startTime: string;
  endTime: string;
  description: string;
};

type Notice = {
  type: 'success' | 'error';
  message: string;
} | null;

const emptyForm = (date = todayInIsrael()): SlotForm => ({
  category: 'friday_hosting',
  date,
  startTime: '09:00',
  endTime: '10:00',
  description: '',
});

const MANAGER_EMAIL = 'itamar.zernitsky@gmail.com';

function ownerName(slot: ScheduleSlot) {
  return slot.profiles?.display_name || 'משתמש ללא שם';
}

function explainDatabaseError(error: { code?: string; message?: string }) {
  const message = error.message || '';

  if (error.code === '23P01' || message.includes('schedule_slots_no_overlap')) {
    return 'הזמן הזה כבר תפוס בלוח. בחרו טווח אחר.';
  }

  if (error.code === '42501') {
    return 'אין הרשאה לבצע את הפעולה הזו.';
  }

  return 'משהו לא נשמר. נסו שוב בעוד רגע.';
}

function csvCell(value: string) {
  return `"${value.replace(/"/g, '""')}"`;
}

function slotDurationHours(slot: ScheduleSlot) {
  return Math.max(0, (new Date(slot.ends_at).getTime() - new Date(slot.starts_at).getTime()) / 3_600_000);
}

function formatHours(hours: number) {
  return hours.toLocaleString('he-IL', {
    maximumFractionDigits: 1,
    minimumFractionDigits: Number.isInteger(hours) ? 0 : 1,
  });
}

export default function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<ProfileRow | null>(null);
  const [slots, setSlots] = useState<ScheduleSlot[]>([]);
  const [selectedDate, setSelectedDate] = useState(todayInIsrael());
  const [selectedSlotId, setSelectedSlotId] = useState<string | null>(null);
  const [activeCategory, setActiveCategory] = useState<CategoryFilter>('all');
  const [form, setForm] = useState<SlotForm>(() => emptyForm());
  const [editingSlotId, setEditingSlotId] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice>(null);
  const [loadingSlots, setLoadingSlots] = useState(false);
  const [savingSlot, setSavingSlot] = useState(false);
  const [profileName, setProfileName] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);
  const [loginEmail, setLoginEmail] = useState('');
  const [loginName, setLoginName] = useState('');
  const [sendingLink, setSendingLink] = useState(false);

  const isAdmin = profile?.role === 'admin' || session?.user.email?.toLowerCase() === MANAGER_EMAIL;

  const canEditSlot = useCallback(
    (slot: ScheduleSlot) => isAdmin || slot.owner_id === session?.user.id,
    [isAdmin, session?.user.id],
  );

  const loadSlots = useCallback(async () => {
    const client = supabase;

    if (!client || !session) {
      setSlots([]);
      return;
    }

    setLoadingSlots(true);
    const { data, error } = await client
      .from('schedule_slots')
      .select(
        'id, owner_id, category, starts_at, ends_at, description, created_at, updated_at, profiles:owner_id(display_name, role)',
      )
      .order('starts_at', { ascending: true });

    if (error) {
      setNotice({ type: 'error', message: 'לא הצלחנו לטעון את הלוח.' });
    } else {
      setSlots((data ?? []) as unknown as ScheduleSlot[]);
    }

    setLoadingSlots(false);
  }, [session]);

  useEffect(() => {
    if (!supabase) {
      return;
    }

    let mounted = true;

    supabase.auth.getSession().then(({ data }) => {
      if (mounted) {
        setSession(data.session);
      }
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
    });

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    const client = supabase;
    const currentSession = session;

    if (!client || !currentSession) {
      setProfile(null);
      setProfileName('');
      return;
    }

    let cancelled = false;

    async function ensureProfile(checkedClient: NonNullable<typeof supabase>, checkedSession: Session) {
      const fallbackName =
        (checkedSession.user.user_metadata?.display_name as string | undefined)?.trim() ||
        checkedSession.user.email?.split('@')[0] ||
        'משתמש חדש';

      const { data, error } = await checkedClient
        .from('profiles')
        .select('id, display_name, role, created_at, updated_at')
        .eq('id', checkedSession.user.id)
        .maybeSingle();

      if (cancelled) {
        return;
      }

      if (data) {
        setProfile(data);
        setProfileName(data.display_name);
        return;
      }

      if (error) {
        setNotice({ type: 'error', message: 'לא הצלחנו לטעון את הפרופיל.' });
        return;
      }

      const { data: createdProfile, error: insertError } = await checkedClient
        .from('profiles')
        .insert({ id: checkedSession.user.id, display_name: fallbackName })
        .select('id, display_name, role, created_at, updated_at')
        .single();

      if (insertError) {
        setNotice({ type: 'error', message: 'לא הצלחנו להכין את הפרופיל.' });
        return;
      }

      setProfile(createdProfile);
      setProfileName(createdProfile.display_name);
    }

    ensureProfile(client, currentSession);

    return () => {
      cancelled = true;
    };
  }, [session]);

  useEffect(() => {
    if (session && profile) {
      loadSlots();
    }
  }, [loadSlots, profile, session]);

  useEffect(() => {
    const client = supabase;

    if (!client || !session) {
      return;
    }

    const channel = client
      .channel('schedule-slots-live')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'schedule_slots' },
        () => {
          loadSlots();
        },
      )
      .subscribe();

    return () => {
      void client.removeChannel(channel);
    };
  }, [loadSlots, session]);

  const filteredSlots = useMemo(() => {
    if (activeCategory === 'all') {
      return slots;
    }

    return slots.filter((slot) => slot.category === activeCategory);
  }, [activeCategory, slots]);

  const selectedDaySlots = useMemo(
    () =>
      filteredSlots
        .filter((slot) => slotDateInIsrael(slot.starts_at) === selectedDate)
        .sort((first, second) => first.starts_at.localeCompare(second.starts_at)),
    [filteredSlots, selectedDate],
  );

  const selectedSlot = useMemo(
    () => slots.find((slot) => slot.id === selectedSlotId) ?? null,
    [selectedSlotId, slots],
  );

  const managerStats = useMemo(() => {
    const byUser = new Map<string, { name: string; count: number; hours: number }>();
    let totalHours = 0;

    for (const slot of slots) {
      const hours = slotDurationHours(slot);
      const current = byUser.get(slot.owner_id) ?? {
        name: ownerName(slot),
        count: 0,
        hours: 0,
      };

      current.count += 1;
      current.hours += hours;
      totalHours += hours;
      byUser.set(slot.owner_id, current);
    }

    const users = [...byUser.entries()]
      .map(([id, user]) => ({
        id,
        ...user,
        percent: totalHours > 0 ? (user.hours / totalHours) * 100 : 0,
      }))
      .sort((first, second) => second.hours - first.hours || first.name.localeCompare(second.name, 'he'));

    return {
      totalSlots: slots.length,
      totalHours,
      users,
    };
  }, [slots]);

  const calendarEvents = useMemo(
    () =>
      filteredSlots.map((slot) => {
        const category = CATEGORIES[slot.category];

        return {
          id: slot.id,
          title: `${formatSlotRange(slot.starts_at, slot.ends_at)} · ${category.label} · ${ownerName(slot)}`,
          start: slot.starts_at,
          end: slot.ends_at,
          backgroundColor: category.color,
          borderColor: category.color,
          textColor: '#ffffff',
          extendedProps: { slot },
        };
      }),
    [filteredSlots],
  );

  function resetForm(date = selectedDate) {
    setEditingSlotId(null);
    setSelectedSlotId(null);
    setForm(emptyForm(date));
  }

  function startEdit(slot: ScheduleSlot) {
    setSelectedDate(dateInputInIsrael(slot.starts_at));
    setSelectedSlotId(slot.id);
    setEditingSlotId(slot.id);
    setForm({
      category: slot.category,
      date: dateInputInIsrael(slot.starts_at),
      startTime: timeInputInIsrael(slot.starts_at),
      endTime: timeInputInIsrael(slot.ends_at),
      description: slot.description,
    });
  }

  function handleDateClick(info: DateClickArg) {
    setSelectedDate(info.dateStr);
    resetForm(info.dateStr);
  }

  function handleEventClick(info: EventClickArg) {
    const slot = info.event.extendedProps.slot as ScheduleSlot;
    const slotDate = dateInputInIsrael(slot.starts_at);

    setSelectedDate(slotDate);
    setSelectedSlotId(slot.id);

    if (canEditSlot(slot)) {
      startEdit(slot);
      return;
    }

    setEditingSlotId(null);
    setForm(emptyForm(slotDate));
  }

  function renderEventContent(info: EventContentArg) {
    const slot = info.event.extendedProps.slot as ScheduleSlot;
    const category = CATEGORIES[slot.category];

    return (
      <div className="calendar-event" title={info.event.title}>
        <bdi className="calendar-event__time" dir="ltr">
          {formatSlotRange(slot.starts_at, slot.ends_at)}
        </bdi>
        <span className="calendar-event__label">{category.label}</span>
      </div>
    );
  }

  async function sendMagicLink(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!supabase) {
      return;
    }

    const email = loginEmail.trim();
    const displayName = loginName.trim();

    if (!email) {
      setNotice({ type: 'error', message: 'צריך להזין אימייל.' });
      return;
    }

    setSendingLink(true);
    const { error } = await supabase.auth.signInWithOtp({
      email,
      options: {
        emailRedirectTo: getRedirectUrl(),
        shouldCreateUser: true,
        data: displayName ? { display_name: displayName } : undefined,
      },
    });

    setSendingLink(false);

    if (error) {
      setNotice({ type: 'error', message: 'לא הצלחנו לשלוח קישור התחברות.' });
      return;
    }

    setNotice({ type: 'success', message: 'שלחנו קישור התחברות לאימייל.' });
  }

  async function saveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!supabase || !profile) {
      return;
    }

    const nextName = profileName.trim();

    if (!nextName) {
      setNotice({ type: 'error', message: 'שם התצוגה לא יכול להיות ריק.' });
      return;
    }

    setSavingProfile(true);
    const { data, error } = await supabase
      .from('profiles')
      .update({ display_name: nextName })
      .eq('id', profile.id)
      .select('id, display_name, role, created_at, updated_at')
      .single();

    setSavingProfile(false);

    if (error) {
      setNotice({ type: 'error', message: 'לא הצלחנו לעדכן את השם.' });
      return;
    }

    setProfile(data);
    setNotice({ type: 'success', message: 'השם עודכן.' });
  }

  async function saveSlot(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!supabase || !session) {
      return;
    }

    const startsAt = toUtcIso(form.date, form.startTime);
    const endsAt = toUtcIso(form.date, form.endTime);
    const description = form.description.trim();

    if (!startsAt || !endsAt) {
      setNotice({ type: 'error', message: 'צריך לבחור תאריך ושעות.' });
      return;
    }

    if (new Date(endsAt).getTime() <= new Date(startsAt).getTime()) {
      setNotice({ type: 'error', message: 'שעת הסיום חייבת להיות אחרי שעת ההתחלה.' });
      return;
    }

    const conflict = slots.find(
      (slot) =>
        slot.id !== editingSlotId && overlaps(startsAt, endsAt, slot.starts_at, slot.ends_at),
    );

    if (conflict) {
      setNotice({
        type: 'error',
        message: `הזמן הזה כבר תפוס על ידי ${ownerName(conflict)}.`,
      });
      return;
    }

    setSavingSlot(true);

    const payload = {
      category: form.category,
      starts_at: startsAt,
      ends_at: endsAt,
      description,
    };

    if (editingSlotId) {
      const slot = slots.find((item) => item.id === editingSlotId);

      if (!slot || !canEditSlot(slot)) {
        setNotice({ type: 'error', message: 'אין הרשאה לערוך את הפריט הזה.' });
        setSavingSlot(false);
        return;
      }

      const { error } = await supabase.from('schedule_slots').update(payload).eq('id', editingSlotId);

      setSavingSlot(false);

      if (error) {
        setNotice({ type: 'error', message: explainDatabaseError(error) });
        return;
      }

      setNotice({ type: 'success', message: 'השינוי נשמר.' });
      resetForm(form.date);
      await loadSlots();
      return;
    }

    const { error } = await supabase.from('schedule_slots').insert({
      owner_id: session.user.id,
      ...payload,
    });

    setSavingSlot(false);

    if (error) {
      setNotice({ type: 'error', message: explainDatabaseError(error) });
      return;
    }

    setNotice({ type: 'success', message: 'התיאום נוסף ללוח.' });
    resetForm(form.date);
    await loadSlots();
  }

  async function deleteSlot(slot: ScheduleSlot) {
    if (!supabase || !canEditSlot(slot)) {
      setNotice({ type: 'error', message: 'אין הרשאה למחוק את הפריט הזה.' });
      return;
    }

    const approved = window.confirm('למחוק את התיאום הזה?');

    if (!approved) {
      return;
    }

    const { error } = await supabase.from('schedule_slots').delete().eq('id', slot.id);

    if (error) {
      setNotice({ type: 'error', message: explainDatabaseError(error) });
      return;
    }

    setNotice({ type: 'success', message: 'התיאום נמחק.' });

    if (editingSlotId === slot.id) {
      resetForm(selectedDate);
    }

    if (selectedSlotId === slot.id) {
      setSelectedSlotId(null);
    }

    await loadSlots();
  }

  async function signOut() {
    if (!supabase) {
      return;
    }

    await supabase.auth.signOut();
    setProfile(null);
    setSlots([]);
    setNotice(null);
  }

  function downloadScheduleSheet() {
    const sortedSlots = [...slots].sort((first, second) => first.starts_at.localeCompare(second.starts_at));
    const rows = [
      ['תאריך', 'התחלה', 'סיום', 'סוג תיאום', 'שם', 'תיאור'],
      ...sortedSlots.map((slot) => [
        numericDateInIsrael(slot.starts_at),
        timeInputInIsrael(slot.starts_at),
        timeInputInIsrael(slot.ends_at),
        CATEGORIES[slot.category].label,
        ownerName(slot),
        slot.description,
      ]),
    ];
    const csv = `\uFEFF${rows.map((row) => row.map(csvCell).join(',')).join('\n')}`;
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');

    link.href = url;
    link.download = `לוח-תיאומים-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  if (!isSupabaseConfigured) {
    return <ConfigurationMissing />;
  }

  if (!session) {
    return (
      <LoginScreen
        email={loginEmail}
        name={loginName}
        notice={notice}
        sending={sendingLink}
        onEmailChange={setLoginEmail}
        onNameChange={setLoginName}
        onSubmit={sendMagicLink}
      />
    );
  }

  return (
    <main className="app-shell">
      <header className="topbar">
        <div className="brand">
          <span className="brand__icon" aria-hidden="true">
            <CalendarDays size={26} />
          </span>
          <div>
            <h1>לוח תיאומים</h1>
            <p>כל התיאומים נשמרים בלוח המשותף</p>
          </div>
        </div>

        <div className="topbar__actions">
          {isAdmin && (
            <span className="admin-badge">
              <ShieldCheck size={16} />
              עורך ראשי
            </span>
          )}
          <button className="text-button" type="button" onClick={downloadScheduleSheet}>
            <Download size={18} />
            הורדת גיליון
          </button>
          <button className="icon-button" type="button" onClick={loadSlots} aria-label="רענון">
            <RefreshCw size={18} />
          </button>
          <button className="text-button" type="button" onClick={signOut}>
            <LogOut size={18} />
            יציאה
          </button>
        </div>
      </header>

      {notice && (
        <div className={`notice notice--${notice.type}`} role="status">
          {notice.type === 'success' ? <Check size={18} /> : <X size={18} />}
          <span>{notice.message}</span>
          <button type="button" onClick={() => setNotice(null)} aria-label="סגירת הודעה">
            <X size={16} />
          </button>
        </div>
      )}

      <section className="category-strip" aria-label="סינון לפי סוג תיאום">
        <button
          className={activeCategory === 'all' ? 'category-chip category-chip--active' : 'category-chip'}
          type="button"
          onClick={() => setActiveCategory('all')}
        >
          הכל
        </button>
        {CATEGORY_IDS.map((categoryId) => {
          const category = CATEGORIES[categoryId];

          return (
            <button
              className={
                activeCategory === categoryId ? 'category-chip category-chip--active' : 'category-chip'
              }
              key={categoryId}
              style={{
                '--chip-color': category.color,
                '--chip-bg': category.softColor,
                '--chip-text': category.textColor,
              } as CSSProperties}
              type="button"
              onClick={() => setActiveCategory(categoryId)}
            >
              <span aria-hidden="true" />
              {category.label}
            </button>
          );
        })}
      </section>

      <section className="workspace">
        <div className="calendar-panel">
          <FullCalendar
            buttonText={{ today: 'היום', month: 'חודש' }}
            dateClick={handleDateClick}
            dayMaxEvents={3}
            direction="rtl"
            eventClick={handleEventClick}
            eventContent={renderEventContent}
            events={calendarEvents}
            expandRows
            fixedWeekCount={false}
            headerToolbar={{
              right: 'prev,next today',
              center: 'title',
              left: '',
            }}
            height="100%"
            initialView="dayGridMonth"
            locale={heLocale}
            plugins={[dayGridPlugin, interactionPlugin]}
            timeZone={TIME_ZONE}
          />
        </div>

        <aside className="day-panel" aria-label="עריכת תיאומים">
          <div className="panel-heading">
            <div>
              <p className="eyebrow">יום נבחר</p>
              <h2>{formatHebrewDate(selectedDate)}</h2>
            </div>
            <button className="text-button text-button--compact" type="button" onClick={() => resetForm()}>
              <Plus size={16} />
              חדש
            </button>
          </div>

          {selectedSlot && (
            <section className="slot-details" aria-label="פרטי התיאום שנבחר">
              <div className="slot-details__heading">
                <span>
                  <Eye size={17} />
                  פרטי תיאום
                </span>
                <button className="icon-button" type="button" onClick={() => setSelectedSlotId(null)}>
                  <X size={16} />
                  <span className="sr-only">סגירת פרטים</span>
                </button>
              </div>
              <div className="slot-details__body">
                <span
                  className="slot-card__category"
                  style={{
                    '--chip-color': CATEGORIES[selectedSlot.category].color,
                    '--chip-bg': CATEGORIES[selectedSlot.category].softColor,
                    '--chip-text': CATEGORIES[selectedSlot.category].textColor,
                  } as CSSProperties}
                >
                  {CATEGORIES[selectedSlot.category].label}
                </span>
                <p>
                  <Clock size={15} />
                  <bdi dir="ltr">{formatSlotRange(selectedSlot.starts_at, selectedSlot.ends_at)}</bdi>
                  <span>{numericDateInIsrael(selectedSlot.starts_at)}</span>
                </p>
                <p>
                  <UserRound size={15} />
                  {ownerName(selectedSlot)}
                </p>
                <p className="slot-details__description">
                  {selectedSlot.description || 'אין תיאור לתיאום הזה.'}
                </p>
                {canEditSlot(selectedSlot) && (
                  <button className="text-button text-button--compact" type="button" onClick={() => startEdit(selectedSlot)}>
                    <Edit3 size={16} />
                    עריכה
                  </button>
                )}
              </div>
            </section>
          )}

          <form className="slot-form" onSubmit={saveSlot}>
            <label>
              סוג תיאום
              <select
                value={form.category}
                onChange={(event) =>
                  setForm((current) => ({ ...current, category: event.target.value as CategoryId }))
                }
              >
                {CATEGORY_IDS.map((categoryId) => (
                  <option key={categoryId} value={categoryId}>
                    {CATEGORIES[categoryId].label}
                  </option>
                ))}
              </select>
            </label>

            <div className="form-grid">
              <label>
                תאריך
                <input
                  className="numeric-input"
                  dir="ltr"
                  type="date"
                  value={form.date}
                  onChange={(event) => {
                    setSelectedDate(event.target.value);
                    setForm((current) => ({ ...current, date: event.target.value }));
                  }}
                />
              </label>
              <label>
                התחלה
                <input
                  className="numeric-input"
                  dir="ltr"
                  type="time"
                  value={form.startTime}
                  onChange={(event) =>
                    setForm((current) => ({ ...current, startTime: event.target.value }))
                  }
                />
              </label>
              <label>
                סיום
                <input
                  className="numeric-input"
                  dir="ltr"
                  type="time"
                  value={form.endTime}
                  onChange={(event) =>
                    setForm((current) => ({ ...current, endTime: event.target.value }))
                  }
                />
              </label>
            </div>

            <label>
              תיאור
              <textarea
                maxLength={1000}
                placeholder="פרטים קצרים שכולם יכולים לראות"
                rows={4}
                value={form.description}
                onChange={(event) =>
                  setForm((current) => ({ ...current, description: event.target.value }))
                }
              />
            </label>

            <div className="form-actions">
              <button className="primary-button" disabled={savingSlot} type="submit">
                {savingSlot ? <Loader2 className="spin" size={18} /> : <Save size={18} />}
                {editingSlotId ? 'שמירת שינוי' : 'הוספה ללוח'}
              </button>
              {editingSlotId && (
                <button className="text-button" type="button" onClick={() => resetForm(form.date)}>
                  <X size={18} />
                  ביטול
                </button>
              )}
            </div>
          </form>

          {isAdmin && (
            <section className="manager-panel" aria-label="כלי מנהל">
              <div className="manager-panel__heading">
                <span>
                  <ChartNoAxesColumnIncreasing size={18} />
                  סטטיסטיקות מנהל
                </span>
              </div>
              <div className="manager-summary">
                <article>
                  <strong>{managerStats.totalSlots}</strong>
                  <span>תיאומים</span>
                </article>
                <article>
                  <strong>{formatHours(managerStats.totalHours)}</strong>
                  <span>שעות</span>
                </article>
                <article>
                  <strong>{managerStats.users.length}</strong>
                  <span>משתמשים</span>
                </article>
              </div>
              <div className="user-stats">
                {managerStats.users.length === 0 ? (
                  <p className="empty-state">אין עדיין נתונים.</p>
                ) : (
                  managerStats.users.map((user) => (
                    <article className="user-stat" key={user.id}>
                      <div className="user-stat__top">
                        <strong>{user.name}</strong>
                        <span>
                          {formatHours(user.hours)} שעות · {user.percent.toFixed(0)}%
                        </span>
                      </div>
                      <div className="user-stat__bar" aria-hidden="true">
                        <span style={{ width: `${Math.max(user.percent, 2)}%` }} />
                      </div>
                      <small>{user.count} תיאומים</small>
                    </article>
                  ))
                )}
              </div>
            </section>
          )}

          <div className="day-list">
            <div className="day-list__heading">
              <h3>תיאומים ביום הזה</h3>
              {loadingSlots && <Loader2 className="spin" size={18} />}
            </div>

            {selectedDaySlots.length === 0 ? (
              <p className="empty-state">אין תיאומים ביום הזה.</p>
            ) : (
              selectedDaySlots.map((slot) => {
                const category = CATEGORIES[slot.category];
                const editable = canEditSlot(slot);

                return (
                  <article className="slot-card" key={slot.id}>
                    <div className="slot-card__top">
                      <span
                        className="slot-card__category"
                        style={{
                          '--chip-color': category.color,
                          '--chip-bg': category.softColor,
                          '--chip-text': category.textColor,
                        } as CSSProperties}
                      >
                        {category.label}
                      </span>
                      <span className="slot-card__time">
                        <Clock size={15} />
                        <bdi dir="ltr">{formatSlotRange(slot.starts_at, slot.ends_at)}</bdi>
                      </span>
                    </div>
                    <p className="slot-card__owner">
                      <UserRound size={15} />
                      {ownerName(slot)}
                    </p>
                    {slot.description && <p className="slot-card__description">{slot.description}</p>}
                    {editable && (
                      <div className="slot-card__actions">
                        <button className="icon-button" type="button" onClick={() => startEdit(slot)}>
                          <Edit3 size={17} />
                          <span className="sr-only">עריכה</span>
                        </button>
                        <button className="icon-button icon-button--danger" type="button" onClick={() => deleteSlot(slot)}>
                          <Trash2 size={17} />
                          <span className="sr-only">מחיקה</span>
                        </button>
                      </div>
                    )}
                  </article>
                );
              })
            )}
          </div>

          <form className="profile-box" onSubmit={saveProfile}>
            <label>
              השם שלי
              <input
                value={profileName}
                onChange={(event) => setProfileName(event.target.value)}
                maxLength={80}
              />
            </label>
            <button className="text-button text-button--compact" disabled={savingProfile} type="submit">
              {savingProfile ? <Loader2 className="spin" size={16} /> : <Save size={16} />}
              שמירה
            </button>
          </form>
        </aside>
      </section>
    </main>
  );
}

type LoginScreenProps = {
  email: string;
  name: string;
  notice: Notice;
  sending: boolean;
  onEmailChange: (value: string) => void;
  onNameChange: (value: string) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
};

function LoginScreen({
  email,
  name,
  notice,
  sending,
  onEmailChange,
  onNameChange,
  onSubmit,
}: LoginScreenProps) {
  return (
    <main className="auth-page">
      <section className="auth-card">
        <div className="auth-card__icon" aria-hidden="true">
          <CalendarDays size={34} />
        </div>
        <h1>לוח תיאומים</h1>
        <p>כניסה עם קישור חד-פעמי לאימייל</p>

        {notice && (
          <div className={`notice notice--${notice.type}`} role="status">
            {notice.type === 'success' ? <Check size={18} /> : <X size={18} />}
            <span>{notice.message}</span>
          </div>
        )}

        <form className="auth-form" onSubmit={onSubmit}>
          <label>
            שם לתצוגה
            <input
              autoComplete="name"
              maxLength={80}
              value={name}
              onChange={(event) => onNameChange(event.target.value)}
              placeholder="לדוגמה: איתמר"
            />
          </label>
          <label>
            אימייל
            <input
              autoComplete="email"
              inputMode="email"
              type="email"
              value={email}
              onChange={(event) => onEmailChange(event.target.value)}
              placeholder="name@example.com"
            />
          </label>
          <button className="primary-button primary-button--full" disabled={sending} type="submit">
            {sending ? <Loader2 className="spin" size={18} /> : <Mail size={18} />}
            שליחת קישור
          </button>
        </form>
      </section>
    </main>
  );
}

function ConfigurationMissing() {
  return (
    <main className="auth-page">
      <section className="auth-card">
        <div className="auth-card__icon" aria-hidden="true">
          <ShieldCheck size={34} />
        </div>
        <h1>חיבור Supabase חסר</h1>
        <p>צריך להגדיר את כתובת הפרויקט ואת המפתח הציבורי בקובץ הסביבה.</p>
        <code>VITE_SUPABASE_URL</code>
        <code>VITE_SUPABASE_ANON_KEY</code>
      </section>
    </main>
  );
}
