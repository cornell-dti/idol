import {
  serializeRecruitmentTimelineEvents,
  toStoredRecruitmentEvent
} from '../src/utils/recruitmentTimelineWebsite';

const websiteEvent = {
  title: 'Technical Interviews',
  description: 'Interview for your subteam.',
  type: 'interview',
  freshmen: { date: 'October 27-28', endDate: 'October 28', isTentative: false },
  upperclassmen: { date: 'September 13-14', endDate: 'September 14', isTentative: false },
  spring: { date: 'February 8-9', endDate: 'February 9', isTentative: false }
};

test('imports and exports website ranges without appending the end day', () => {
  const storedEvent = toStoredRecruitmentEvent(websiteEvent, 2026);

  expect(storedEvent.freshmen).toEqual({
    date: 'October 27-28',
    startDate: '2026-10-27',
    endDate: '2026-10-28',
    isTentative: false
  });
  expect(storedEvent.spring).toMatchObject({ startDate: '2027-02-08', endDate: '2027-02-09' });
  expect(
    JSON.parse(serializeRecruitmentTimelineEvents([{ id: 'interviews', ...storedEvent }]))
  ).toEqual({ events: [websiteEvent] });
});

test('rebuilds the website range from ISO dates for previously imported events', () => {
  const storedEvent = toStoredRecruitmentEvent(websiteEvent, 2026);
  const events = [
    {
      ...storedEvent,
      id: 'interviews',
      freshmen: { ...storedEvent.freshmen!, date: 'October 27-28-28' },
      upperclassmen: { ...storedEvent.upperclassmen!, date: 'September 13-14-14' },
      spring: { ...storedEvent.spring!, date: 'February 8-9-9' }
    }
  ];

  expect(JSON.parse(serializeRecruitmentTimelineEvents(events))).toEqual({
    events: [websiteEvent]
  });
});

test('supports start-only labels with an end date and preserves labels without endpoints', () => {
  const olderWebsiteEvent = {
    ...websiteEvent,
    freshmen: { date: 'October 31', endDate: 'November 2', isTentative: true, time: '5-6PM' },
    spring: { date: 'February 8-9', isTentative: false }
  };
  const storedEvent = toStoredRecruitmentEvent(olderWebsiteEvent, 2026);
  const exportedEvents = JSON.parse(
    serializeRecruitmentTimelineEvents([{ id: 'interviews', ...storedEvent }])
  );

  expect(exportedEvents.events).toEqual([
    {
      ...olderWebsiteEvent,
      freshmen: { ...olderWebsiteEvent.freshmen, date: 'October 31-November 2' }
    }
  ]);
});
