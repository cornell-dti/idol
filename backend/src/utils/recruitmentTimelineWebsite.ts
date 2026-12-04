type Cycle = 'freshmen' | 'upperclassmen' | 'spring';

type WebsiteEventDate = {
  date: string;
  endDate?: string;
  isTentative: boolean;
  time?: string;
};

export type WebsiteRecruitmentEvent = {
  title: string;
  description: string;
  location?: string;
  isLocationTentative?: boolean;
  type: string;
  link?: string;
  freshmen?: WebsiteEventDate;
  upperclassmen?: WebsiteEventDate;
  spring?: WebsiteEventDate;
};

const cycles: Cycle[] = ['freshmen', 'upperclassmen', 'spring'];
const monthNumbers: Record<string, number> = {
  January: 1,
  February: 2,
  March: 3,
  April: 4,
  May: 5,
  June: 6,
  July: 7,
  August: 8,
  September: 9,
  October: 10,
  November: 11,
  December: 12
};

const toISODate = (date: string, fallRecruitmentYear: number): string => {
  const match = date.match(
    /^(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{1,2})/
  );
  if (!match) throw new Error(`Cannot infer an ISO date from "${date}".`);

  const month = monthNumbers[match[1]];
  const year = month >= 8 ? fallRecruitmentYear : fallRecruitmentYear + 1;
  return `${year}-${String(month).padStart(2, '0')}-${match[2].padStart(2, '0')}`;
};

const formatDisplayDate = (startDate: string): string =>
  new Intl.DateTimeFormat('en-US', {
    month: 'long',
    day: 'numeric',
    timeZone: 'UTC'
  }).format(new Date(`${startDate}T00:00:00Z`));

const formatDateRange = (startDate: string, endDate: string): string => {
  const startMonth = startDate.split(' ')[0];
  const endDay = endDate.startsWith(`${startMonth} `)
    ? endDate.slice(startMonth.length + 1)
    : endDate;
  return `${startDate}-${endDay}`;
};

export const toStoredRecruitmentEvent = (
  websiteEvent: WebsiteRecruitmentEvent,
  fallRecruitmentYear: number
): Omit<RecruitmentTimelineEvent, 'id' | 'order'> => {
  const event: Omit<RecruitmentTimelineEvent, 'id' | 'order'> = { ...websiteEvent };

  cycles.forEach((cycle) => {
    const eventDate = websiteEvent[cycle];
    if (!eventDate) return;

    const { date, endDate, ...details } = eventDate;
    const startDate = toISODate(date, fallRecruitmentYear);
    event[cycle] = {
      ...details,
      date: endDate ? formatDateRange(formatDisplayDate(startDate), endDate) : date,
      startDate,
      ...(endDate ? { endDate: toISODate(endDate, fallRecruitmentYear) } : {})
    };
  });

  return event;
};

const toWebsiteEventDate = (eventDate?: RecruitmentEventDate): WebsiteEventDate | undefined => {
  if (!eventDate) return undefined;

  const endDate = eventDate.endDate ? formatDisplayDate(eventDate.endDate) : undefined;
  return {
    date:
      endDate && eventDate.startDate
        ? formatDateRange(formatDisplayDate(eventDate.startDate), endDate)
        : eventDate.date,
    ...(endDate ? { endDate } : {}),
    isTentative: eventDate.isTentative,
    ...(eventDate.time ? { time: eventDate.time } : {})
  };
};

const toWebsiteEvent = (event: RecruitmentTimelineEvent): WebsiteRecruitmentEvent => {
  const websiteEvent: WebsiteRecruitmentEvent = {
    title: event.title,
    description: event.description,
    ...(event.location ? { location: event.location } : {}),
    ...(event.isLocationTentative ? { isLocationTentative: true } : {}),
    type: event.type,
    ...(event.link ? { link: event.link } : {})
  };

  cycles.forEach((cycle) => {
    const eventDate = toWebsiteEventDate(event[cycle]);
    if (eventDate) websiteEvent[cycle] = eventDate;
  });

  return websiteEvent;
};

const formatEventDate = (eventDate: WebsiteEventDate): string =>
  `{ "date": ${JSON.stringify(eventDate.date)}${
    eventDate.endDate ? `, "endDate": ${JSON.stringify(eventDate.endDate)}` : ''
  }, "isTentative": ${eventDate.isTentative}${
    eventDate.time ? `, "time": ${JSON.stringify(eventDate.time)}` : ''
  } }`;

const formatEvent = (event: WebsiteRecruitmentEvent): string => {
  const fields = [
    `"title": ${JSON.stringify(event.title)}`,
    `"description": ${JSON.stringify(event.description)}`,
    ...(event.location ? [`"location": ${JSON.stringify(event.location)}`] : []),
    `"type": ${JSON.stringify(event.type)}`,
    ...(event.link ? [`"link": ${JSON.stringify(event.link)}`] : []),
    ...(event.isLocationTentative ? [`"isLocationTentative": true`] : []),
    ...cycles.flatMap((cycle) =>
      event[cycle] ? [`"${cycle}": ${formatEventDate(event[cycle] as WebsiteEventDate)}`] : []
    )
  ];

  return `    {\n${fields
    .map((field, index) => `      ${field}${index === fields.length - 1 ? '' : ','}`)
    .join('\n')}\n    }`;
};

export const serializeRecruitmentTimelineEvents = (
  events: readonly RecruitmentTimelineEvent[]
): string => {
  const websiteEvents = [...events]
    .sort(
      (eventA, eventB) =>
        (eventA.order ?? Number.MAX_SAFE_INTEGER) - (eventB.order ?? Number.MAX_SAFE_INTEGER) ||
        eventA.title.localeCompare(eventB.title)
    )
    .map(toWebsiteEvent);

  return `{\n  "events": [\n${websiteEvents.map(formatEvent).join(',\n')}\n  ]\n}\n`;
};
