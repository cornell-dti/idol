/**
 * Makes a string lowercase and splits it into words (this ignores spaces and punctuation)
 * @param text the string to split
 * @returns the list of words
 */
const toListofWords = (text: string): string[] => {
  const words: string[] = [];
  let current = '';
  Array.from(text.toLowerCase()).forEach((char) => {
    const isLetter = char.toLowerCase() !== char.toUpperCase();
    const isDigit = char >= '0' && char <= '9';
    if (isLetter || isDigit) {
      current += char;
    } else if (current) {
      words.push(current);
      current = '';
    }
  });
  if (current) words.push(current);
  return words;
};

/**
 * Finds all the shoutouts meant for a specified member.
 * If the shoutout post is tagged, only members tagged receives the shoutout.
 * Else, the member's first or last name must appear as a full word.
 * @param shoutouts all shoutouts
 * @param firstName the member's first name
 * @param lastName the member's last name
 * @returns the member's shoutouts
 */
export default function receivedShoutouts(
  shoutouts: Shoutout[],
  firstName: string,
  lastName: string
): Shoutout[] {
  const first = firstName.trim().toLowerCase();
  const last = lastName.trim().toLowerCase();
  if (!first && !last) return [];
  const fullName = toListofWords(`${first} ${last}`).join(' ');

  return shoutouts.filter((shoutout) => {
    const tags = shoutout.tags ?? [];
    if (tags.length > 0) {
      return tags.some((tag) => toListofWords(tag).join(' ') === fullName);
    }
    const words = toListofWords(shoutout.receiver);
    return (first !== '' && words.includes(first)) || (last !== '' && words.includes(last));
  });
}
