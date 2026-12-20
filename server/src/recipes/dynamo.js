// Amazon DynamoDB recipe store.
//
// Table (see docs/AWS_SETUP.md):  AndaazRecipes
//   partition key  familyId (S)   one cookbook per family
//   sort key       recipeId (S)
// The whole recipe is stored as one document attribute `recipe`, so the app can evolve
// its recipe shape without table migrations. Item size limit is 400 KB; the API rejects
// larger recipes with a clear message.

import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, PutCommand, GetCommand, QueryCommand, DeleteCommand } from '@aws-sdk/lib-dynamodb';
import { config } from '../config.js';
import { isValidRecipeId } from './validate.js';
import { HttpError } from '../httpError.js';

export function createDynamoRecipeStore({ client, table = config.aws.table, region = config.aws.region } = {}) {
  let doc = client;
  const db = () =>
    (doc ||= DynamoDBDocumentClient.from(new DynamoDBClient({ region }), { marshallOptions: { removeUndefinedValues: true } }));
  const need = () => {
    if (!table) throw new HttpError(503, 'DynamoDB needs DDB_TABLE in server/.env (see docs/AWS_SETUP.md).');
  };

  return {
    name: 'dynamodb',

    async list(familyId) {
      need();
      const items = [];
      let key;
      do {
        const r = await db().send(
          new QueryCommand({
            TableName: table,
            KeyConditionExpression: 'familyId = :f',
            ExpressionAttributeValues: { ':f': familyId },
            ExclusiveStartKey: key,
          }),
        );
        items.push(...(r.Items || []));
        key = r.LastEvaluatedKey;
      } while (key);
      return items.map((i) => i.recipe).filter(Boolean).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    },

    async get(familyId, id) {
      need();
      if (!isValidRecipeId(id)) return null;
      const r = await db().send(new GetCommand({ TableName: table, Key: { familyId, recipeId: id } }));
      return r.Item?.recipe || null;
    },

    async put(familyId, recipe) {
      need();
      const next = { ...recipe, updatedAt: Date.now(), createdAt: recipe.createdAt || Date.now() };
      if (Buffer.byteLength(JSON.stringify(next)) > 380 * 1024) {
        throw new HttpError(413, 'This recipe is too large for DynamoDB (400 KB limit).');
      }
      await db().send(new PutCommand({ TableName: table, Item: { familyId, recipeId: recipe.id, recipe: next } }));
      return next;
    },

    async remove(familyId, id) {
      need();
      if (!isValidRecipeId(id)) return false;
      const r = await db().send(
        new DeleteCommand({ TableName: table, Key: { familyId, recipeId: id }, ReturnValues: 'ALL_OLD' }),
      );
      return !!r.Attributes;
    },
  };
}
