import { v4 as uuidv4 } from 'uuid';
import {
  memberCollection,
  coffeeChatsCollection,
  db,
  memberPropertiesCollection,
  coffeeChatCategoriesCollection,
  coffeeChatCategoryResponsesCollection
} from '../firebase';
import { DBCoffeeChat } from '../types/DataTypes';
import { getMemberFromDocumentReference, DELETED_MEMBER } from '../utils/memberUtil';
import BaseDao, { FirestoreFilter } from './BaseDao';
import { deleteCollection } from '../utils/firebase-utils';
import { BadRequestError, NotFoundError } from '../utils/errors';

const normalizeNetid = (netid: string): string => netid.trim().toLowerCase();

const alreadySubmittedMessage = 'You have already submitted your coffee chat categories.';

const placeMemberOnCategories = (
  transaction: FirebaseFirestore.Transaction,
  snapshot: FirebaseFirestore.QuerySnapshot<CoffeeChatCategory>,
  member: MemberDetails,
  categoryNames: readonly string[]
): string[] => {
  const selected = new Set(categoryNames);
  const normalizedNetid = normalizeNetid(member.netid);
  const saved: string[] = [];

  snapshot.docs.forEach((doc) => {
    const category = doc.data();
    const shouldBeIn = selected.has(category.name);
    const alreadyIn = category.members.some(
      (entry) => normalizeNetid(entry.netid) === normalizedNetid
    );
    if (shouldBeIn) saved.push(category.name);
    if (alreadyIn === shouldBeIn) return;

    const members = shouldBeIn
      ? [...category.members, { name: member.name, netid: member.netid }]
      : category.members.filter((entry) => normalizeNetid(entry.netid) !== normalizedNetid);
    transaction.update(doc.ref, { members });
  });

  return saved;
};

async function renameCoffeeChats(previousName: string, name: string): Promise<void> {
  const snapshot = await coffeeChatsCollection.where('category', '==', previousName).get();
  // Archived chats stay under the category they were submitted with. Categories change between semesters, and those records belong to the old name.
  const current = snapshot.docs.filter((doc) => doc.data().isArchived === false);
  const batchSize = 500;
  const commits: Promise<FirebaseFirestore.WriteResult[]>[] = [];
  for (let i = 0; i < current.length; i += batchSize) {
    const batch = db.batch();
    current.slice(i, i + batchSize).forEach((doc) => {
      batch.update(doc.ref, { category: name });
    });
    commits.push(batch.commit());
  }
  await Promise.all(commits);
}

async function clearCategoryMembers(): Promise<void> {
  const snapshot = await coffeeChatCategoriesCollection.get();
  const batchSize = 500;
  const commits: Promise<FirebaseFirestore.WriteResult[]>[] = [];
  for (let i = 0; i < snapshot.docs.length; i += batchSize) {
    const batch = db.batch();
    snapshot.docs.slice(i, i + batchSize).forEach((doc) => {
      batch.update(doc.ref, { members: [] });
    });
    commits.push(batch.commit());
  }
  await Promise.all(commits);
}

async function materializeCoffeeChat(dbCoffeeChat: DBCoffeeChat): Promise<CoffeeChat> {
  const submitter =
    (await getMemberFromDocumentReference(dbCoffeeChat.submitter)) ?? DELETED_MEMBER;
  const otherMember = !dbCoffeeChat.isNonIDOLMember
    ? (await getMemberFromDocumentReference(
        dbCoffeeChat.otherMember as FirebaseFirestore.DocumentReference
      )) ?? DELETED_MEMBER
    : (dbCoffeeChat.otherMember as unknown as IdolMember);

  return {
    ...dbCoffeeChat,
    submitter,
    otherMember
  };
}

async function serializeCoffeeChat(coffeeChat: CoffeeChat): Promise<DBCoffeeChat> {
  const submitter = memberCollection.doc(coffeeChat.submitter.email);
  const otherMember = !coffeeChat.isNonIDOLMember
    ? memberCollection.doc(coffeeChat.otherMember.email)
    : coffeeChat.otherMember;

  return {
    ...coffeeChat,
    submitter,
    otherMember
  };
}

export default class CoffeeChatDao extends BaseDao<CoffeeChat, DBCoffeeChat> {
  constructor() {
    super(coffeeChatsCollection, materializeCoffeeChat, serializeCoffeeChat);
  }

  /**
   * Creates a new coffee chat for member
   * @param coffeeChat - Newly created CoffeeChat object.
   * If provided, the object uuid will be used. If not, a new one will be generated.
   * The pending field will be set to true by default.
   */
  async createCoffeeChat(coffeeChat: CoffeeChat): Promise<CoffeeChat> {
    const coffeeChatWithUUID = {
      ...coffeeChat,
      status: 'pending' as Status,
      uuid: coffeeChat.uuid ? coffeeChat.uuid : uuidv4(),
      date: new Date().getTime()
    };
    return this.createDocument(coffeeChatWithUUID.uuid, coffeeChatWithUUID);
  }

  /**
   * Gets the coffee chats
   * @param uuid - DB uuid of coffee chat
   */
  async getCoffeeChat(uuid: string): Promise<CoffeeChat | null> {
    return this.getDocument(uuid);
  }

  /**
   * Gets all coffee chats
   */
  async getAllCoffeeChats(): Promise<CoffeeChat[]> {
    const chats = await this.getDocuments();
    return chats.filter((chat) => chat.submitter.email !== DELETED_MEMBER.email);
  }

  /**
   * Updates a coffee chat. The submitter and otherMember are never changed after a chat is created,
   * so they are left out of the update. This keeps the stored member references intact when a
   * deleted member is shown as DELETED_MEMBER.
   * @param coffeeChat - updated Coffee Chat object
   */
  async updateCoffeeChat(coffeeChat: CoffeeChat): Promise<CoffeeChat> {
    const { submitter, otherMember, ...fieldsToUpdate } = coffeeChat;
    await this.collection.doc(coffeeChat.uuid).update(fieldsToUpdate);
    return coffeeChat;
  }

  /**
   * Gets all coffee chat that a user has submitted
   * @param submitterEmail - email of submitter whose coffee chats should be fetched
   * @param status - the status of fetched coffee chats (optional)
   * @param otherMember - additional filter for coffee chats with otherMember (optional)
   */
  async getCoffeeChatsByUser(
    submitterEmail: string,
    status?: Status,
    otherMember?: IdolMember
  ): Promise<CoffeeChat[]> {
    const filters: FirestoreFilter[] = [
      {
        field: 'submitter',
        comparisonOperator: '==',
        value: memberCollection.doc(submitterEmail)
      }
    ];

    if (otherMember) {
      filters.push({
        field: 'otherMember',
        comparisonOperator: '==',
        value: memberCollection.doc(otherMember.email)
      });
    }

    if (status) {
      filters.push({
        field: 'status',
        comparisonOperator: '==',
        value: status
      });
    }

    const chats = await this.getDocuments(filters);
    return chats.filter((chat) => chat.submitter.email !== DELETED_MEMBER.email);
  }

  /**
   * Deletes a coffee chat
   * @param uuid - DB uuid of CoffeeChat
   */
  async deleteCoffeeChat(uuid: string): Promise<void> {
    await this.deleteDocument(uuid);
  }

  /**
   * Deletes all coffee chats for all users
   */
  static async clearAllCoffeeChats(): Promise<void> {
    await deleteCollection(db, 'coffee-chats', 500);
  }

  /**
   * Semester reset: archives current coffee chats, deletes previously archived ones,
   * clears every category's members, and deletes one-submission records so members
   * can submit categories again.
   */
  static async archiveCoffeeChats(): Promise<void> {
    const coffeeChatsToDelete = await coffeeChatsCollection.where('isArchived', '==', true).get();
    const deletePromises = coffeeChatsToDelete.docs.map((doc) => doc.ref.delete());

    const coffeeChatsToArchive = await coffeeChatsCollection.where('isArchived', '==', false).get();
    const batch = db.batch();

    coffeeChatsToArchive.docs.forEach((doc) => {
      batch.update(doc.ref, { isArchived: true });
    });

    await Promise.all([Promise.all(deletePromises), batch.commit()]);
    await Promise.all([
      deleteCollection(db, 'coffee-chat-category-responses', 500),
      clearCategoryMembers()
    ]);
  }

  /**
   * Gets the coffee chat bingo board
   * @returns a 4x4 grid of category names
   */
  static async getCoffeeChatBingoBoard(): Promise<string[][]> {
    const categories = await CoffeeChatDao.getAllCategories();
    const flat = categories.map((c) => c.name);
    return [flat.slice(0, 4), flat.slice(4, 8), flat.slice(8, 12), flat.slice(12, 16)];
  }

  /**
   * Gets all coffee chat categories sorted by index
   * @returns an array of sorted CoffeeChatCategory objects
   */
  static async getAllCategories(): Promise<CoffeeChatCategory[]> {
    const snapshot = await coffeeChatCategoriesCollection.get();
    return snapshot.docs.map((doc) => doc.data()).sort((a, b) => a.index - b.index);
  }

  /**
   * Updates all coffee chat categories
   * @param categories - array of CoffeeChatCategory objects to update
   */
  static async updateCategories(categories: CoffeeChatCategory[]): Promise<void> {
    const batch = db.batch();
    for (const category of categories) {
      const docRef = coffeeChatCategoriesCollection.doc(String(category.index));
      batch.set(docRef, category);
    }
    await batch.commit();
  }

  /**
   * Updates the members list for a single coffee chat category
   * @param index - the index of the category to update, used as the document ID
   * @param members - the new members list for this category
   */
  static async updateCategoryMembers(index: number, members: MemberDetails[]): Promise<void> {
    await coffeeChatCategoriesCollection.doc(String(index)).update({ members });
  }

  /**
   * Renames one category and retitles current coffee chats that used the old name,
   * so the bingo board and review counts stay attached to it. Archived chats are left alone.
   * @param index - the category document id
   * @param name - the new category name
   * @returns the category with its new name
   */
  static async renameCategory(index: number, name: string): Promise<CoffeeChatCategory> {
    const trimmed = name.trim();
    if (!trimmed) throw new BadRequestError('Category name is required.');
    if (trimmed.length > 200) {
      throw new BadRequestError('Category name should be 200 characters or fewer.');
    }

    const docRef = coffeeChatCategoriesCollection.doc(String(index));
    const snapshot = await docRef.get();
    if (!snapshot.exists) {
      throw new NotFoundError(`Coffee chat category ${index} was not found.`);
    }
    const category = snapshot.data() as CoffeeChatCategory;
    if (category.name === trimmed) return category;

    const categories = await CoffeeChatDao.getAllCategories();
    const duplicate = categories.some(
      (other) => other.index !== index && other.name.trim().toLowerCase() === trimmed.toLowerCase()
    );
    if (duplicate) throw new BadRequestError(`A category named '${trimmed}' already exists!`);

    await docRef.update({ name: trimmed });
    await renameCoffeeChats(category.name, trimmed);
    return { ...category, name: trimmed };
  }

  /**
   * Gets the category names that currently list this member.
   * @param netid - the member's netid
   */
  static async getCategoryNamesForMember(netid: string): Promise<string[]> {
    const categories = await CoffeeChatDao.getAllCategories();
    const normalizedNetid = netid.trim().toLowerCase();
    return categories
      .filter((category) =>
        category.members.some((entry) => entry.netid.trim().toLowerCase() === normalizedNetid)
      )
      .map((category) => category.name);
  }

  /**
   * Adds the member to each selected category and removes them from the rest.
   * @param member - the member to place on the category lists
   * @param categoryNames - category names the member fits
   * @returns the category names the member now belongs to
   */
  static async setMemberCategories(
    member: MemberDetails,
    categoryNames: string[]
  ): Promise<string[]> {
    return db.runTransaction(async (transaction) => {
      const snapshot = await transaction.get(coffeeChatCategoriesCollection);
      return placeMemberOnCategories(transaction, snapshot, member, categoryNames);
    });
  }

  /**
   * Whether this member has used their one category-form submission.
   * @param netid - the member's netid
   */
  static async hasSubmittedCategoryResponse(netid: string): Promise<boolean> {
    const responseId = normalizeNetid(netid);
    if (!responseId) return false;
    const response = await coffeeChatCategoryResponsesCollection.doc(responseId).get();
    return response.exists;
  }

  /**
   * Deletes the member's one-submission record. Category lists are left unchanged.
   * @param netid - the member's netid
   */
  static async deleteCategoryResponse(netid: string): Promise<void> {
    const responseId = normalizeNetid(netid);
    if (!responseId) return;
    await coffeeChatCategoryResponsesCollection.doc(responseId).delete();
  }

  /**
   * Records the member's one category-form submission and updates the lists to match.
   * A second call leaves the lists unchanged.
   * @param member - the member to place on the category lists
   * @param categoryNames - category names the member fits
   * @returns the category names the member now belongs to
   */
  static async submitMemberCategories(
    member: MemberDetails,
    categoryNames: string[]
  ): Promise<string[]> {
    const responseId = normalizeNetid(member.netid);
    if (!responseId) {
      throw new BadRequestError('A netid is required to submit coffee chat categories.');
    }
    const responseRef = coffeeChatCategoryResponsesCollection.doc(responseId);

    return db.runTransaction(async (transaction) => {
      const response = await transaction.get(responseRef);
      const snapshot = await transaction.get(coffeeChatCategoriesCollection);
      if (response.exists) {
        throw new BadRequestError(alreadySubmittedMessage);
      }

      const saved = placeMemberOnCategories(transaction, snapshot, member, categoryNames);
      transaction.set(responseRef, { submittedAt: Date.now() });
      return saved;
    });
  }

  /**
   * Gets the properties for a specific member
   * @param email - The email of the member whose properties we want to retrieve.
   * @returns A promise that resolves to an MemberProperties object or undefined.
   */
  static async getMemberProperties(email: string): Promise<MemberProperties | undefined> {
    return memberPropertiesCollection
      .doc(email)
      .get()
      .then((docRef) => docRef.data());
  }

  /**
   * Creates the properties for a specific member
   * @param email - the email of the member whose properties we want to create.
   * @param properties - the properties of the member
   * @returns A promise that resolves to an MemberProperties object or undefined.
   */
  static async createMemberProperties(email: string, properties: MemberProperties) {
    return memberPropertiesCollection.doc(email).set(properties);
  }

  /**
   * Deletes the properties for a specific member
   * @param email - the email of the member whose properties we want to delete.
   */
  static async deleteMemberProperties(email: string): Promise<void> {
    memberPropertiesCollection.doc(email).delete();
  }

  /**
   * Gets coffee chat suggestions
   * @returns a CoffeeChatSuggestions object
   */
  static async getCoffeeChatSuggestions(): Promise<CoffeeChatSuggestions> {
    const categories = await CoffeeChatDao.getAllCategories();
    return Object.fromEntries(categories.map((cat) => [cat.name, cat.members]));
  }
}
