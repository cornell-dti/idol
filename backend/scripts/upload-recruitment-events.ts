/* backend/scripts/upload-recruitment-events.ts */

/// <reference types="common-types" />

import fs from 'fs';
import path from 'path';
import { db } from '../src/firebase';
import { deleteCollection } from '../src/utils/firebase-utils';
import {
  toStoredRecruitmentEvent,
  WebsiteRecruitmentEvent
} from '../src/utils/recruitmentTimelineWebsite';

const RECRUITMENT_TIMELINE_COLLECTION = 'recruitment-timeline-events';
const forceUpload = process.argv.includes('--force');

const slugify = (title: string) =>
  title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

const getFallRecruitmentYear = (): number => {
  const year = Number(process.env.RECRUITMENT_FALL_YEAR);
  if (!Number.isInteger(year) || year < 2000) {
    throw new Error(
      'Set RECRUITMENT_FALL_YEAR to the year of the fall recruitment cycle, for example 2026.'
    );
  }
  return year;
};

const main = async () => {
  const collection = db.collection(RECRUITMENT_TIMELINE_COLLECTION);
  const existingEvents = await collection.limit(1).get();

  if (!forceUpload && !existingEvents.empty) {
    throw new Error(
      `Refusing to upload because ${RECRUITMENT_TIMELINE_COLLECTION} is not empty. ` +
        'Re-run with --force to replace events from the JSON file.'
    );
  }

  const filePath = path.resolve(
    __dirname,
    '../../new-dti-website-redesign/src/app/apply/events.json'
  );

  const raw = fs.readFileSync(filePath, 'utf8');
  const { events } = JSON.parse(raw) as { events: WebsiteRecruitmentEvent[] };
  const fallRecruitmentYear = getFallRecruitmentYear();
  const storedEvents = events.map((event) => toStoredRecruitmentEvent(event, fallRecruitmentYear));

  if (forceUpload && !existingEvents.empty) {
    await deleteCollection(db, RECRUITMENT_TIMELINE_COLLECTION, 500);
    // eslint-disable-next-line no-console
    console.log(`Deleted existing ${RECRUITMENT_TIMELINE_COLLECTION} events.`);
  }

  const batch = db.batch();

  storedEvents.forEach((event, index) => {
    const id = `${index}-${slugify(event.title)}`;
    const ref = collection.doc(id);

    batch.set(ref, {
      ...event,
      order: index
    });
  });

  await batch.commit();
  // eslint-disable-next-line no-console
  console.log(`Uploaded ${events.length} recruitment timeline events.`);
};

main().catch((error) => {
  // eslint-disable-next-line no-console
  console.error(error);
  process.exitCode = 1;
});
