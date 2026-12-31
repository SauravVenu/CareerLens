import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  AttributesServiceError,
  coreLoadStudentAttributes,
  coreSyncStudentAttributes,
  createEmptyAttributeMap,
} from "./attributesCore.ts";

const ATTR_STRENGTH = {
  id: "11111111-1111-1111-1111-111111111111",
  student_id: "00000000-0000-0000-0000-000000000001",
  attribute_type: "strength",
  label: "Problem Solving",
  notes: "Strong in math competitions",
  created_at: "2026-12-29T10:00:00Z",
  updated_at: "2026-12-29T10:00:00Z",
};

const ATTR_SKILL = {
  id: "22222222-2222-2222-2222-222222222222",
  student_id: "00000000-0000-0000-0000-000000000001",
  attribute_type: "skill",
  label: "Python",
  notes: null,
  created_at: "2026-12-29T10:00:00Z",
  updated_at: "2026-12-29T10:00:00Z",
};

describe("attributesCore — Student Attributes API integration", () => {
  it("loads and groups attributes by category with serverId preserved", async () => {
    const grouped = await coreLoadStudentAttributes({
      listAttributes: async () => ({
        items: [ATTR_STRENGTH, ATTR_SKILL],
        total: 2,
      }),
    });

    assert.equal(grouped.strength.length, 1);
    assert.equal(grouped.strength[0].serverId, ATTR_STRENGTH.id);
    assert.equal(grouped.strength[0].notes, "Strong in math competitions");
    assert.equal(grouped.skill.length, 1);
    assert.equal(grouped.skill[0].serverId, ATTR_SKILL.id);
    assert.equal(grouped.skill[0].notes, "");
    assert.equal(grouped.weakness.length, 0);
    assert.equal(grouped.interest.length, 0);
  });

  it("returns empty groups cleanly when backend responds 404 PROFILE_NOT_FOUND", async () => {
    const grouped = await coreLoadStudentAttributes({
      listAttributes: async () => {
        throw { status: 404, code: "PROFILE_NOT_FOUND", message: "No profile yet" };
      },
    });
    assert.deepEqual(grouped, createEmptyAttributeMap());
  });

  it("creates new attributes and maps server-assigned UUIDs back to entries", async () => {
    const createdPayloads = [];
    const result = await coreSyncStudentAttributes(
      {
        previous: createEmptyAttributeMap(),
        next: {
          ...createEmptyAttributeMap(),
          interest: [
            { id: "local-1", label: "  Robotics ", notes: " Built a line follower " },
          ],
        },
      },
      {
        createAttribute: async (payload) => {
          createdPayloads.push(payload);
          return {
            id: "33333333-3333-3333-3333-333333333333",
            student_id: "00000000-0000-0000-0000-000000000001",
            attribute_type: payload.attribute_type,
            label: payload.label,
            notes: payload.notes ?? null,
            created_at: "2026-12-29T10:00:00Z",
            updated_at: "2026-12-29T10:00:00Z",
          };
        },
        patchAttribute: async () => {
          throw new Error("Should not patch");
        },
        deleteAttribute: async () => {
          throw new Error("Should not delete");
        },
      }
    );

    assert.equal(result.createdCount, 1);
    assert.equal(result.updatedCount, 0);
    assert.equal(result.deletedCount, 0);
    assert.deepEqual(createdPayloads, [
      { attribute_type: "interest", label: "Robotics", notes: "Built a line follower" },
    ]);
    assert.equal(result.attributes.interest[0].serverId, "33333333-3333-3333-3333-333333333333");
    assert.equal(result.attributes.interest[0].id, "33333333-3333-3333-3333-333333333333");
  });

  it("executes DELETE before PATCH and POST when syncing mixed changes", async () => {
    const callOrder = [];
    const prev = {
      ...createEmptyAttributeMap(),
      strength: [
        { id: ATTR_STRENGTH.id, serverId: ATTR_STRENGTH.id, label: "Problem Solving", notes: "Old note" },
      ],
      skill: [
        { id: ATTR_SKILL.id, serverId: ATTR_SKILL.id, label: "Python", notes: "" },
      ],
    };
    const next = {
      ...createEmptyAttributeMap(),
      strength: [
        { id: ATTR_STRENGTH.id, serverId: ATTR_STRENGTH.id, label: "Problem Solving", notes: "Updated note" },
      ],
      skill: [
        { id: "local-new", label: "python", notes: "Re-added" },
      ],
    };

    const result = await coreSyncStudentAttributes(
      { previous: prev, next },
      {
        deleteAttribute: async (id) => {
          callOrder.push(`DELETE:${id}`);
        },
        patchAttribute: async (id, patch) => {
          callOrder.push(`PATCH:${id}`);
          assert.deepEqual(patch, { notes: "Updated note" });
          return { ...ATTR_STRENGTH, notes: "Updated note" };
        },
        createAttribute: async (payload) => {
          callOrder.push(`POST:${payload.label}`);
          return { ...ATTR_SKILL, id: "44444444-4444-4444-4444-444444444444", label: payload.label, notes: payload.notes ?? null };
        },
      }
    );

    assert.deepEqual(callOrder, [
      `DELETE:${ATTR_SKILL.id}`,
      `PATCH:${ATTR_STRENGTH.id}`,
      "POST:python",
    ]);
    assert.equal(result.deletedCount, 1);
    assert.equal(result.updatedCount, 1);
    assert.equal(result.createdCount, 1);
    assert.equal(result.attributes.skill[0].serverId, "44444444-4444-4444-4444-444444444444");
  });

  it("blocks case-insensitive duplicates within the same category before calling API", async () => {
    let called = false;
    await assert.rejects(
      () =>
        coreSyncStudentAttributes(
          {
            previous: createEmptyAttributeMap(),
            next: {
              ...createEmptyAttributeMap(),
              skill: [
                { id: "1", label: "Python", notes: "" },
                { id: "2", label: "  python ", notes: "dup" },
              ],
            },
          },
          {
            createAttribute: async () => {
              called = true;
              return ATTR_SKILL;
            },
            patchAttribute: async () => ATTR_SKILL,
            deleteAttribute: async () => {},
          }
        ),
      (err) => err instanceof AttributesServiceError && err.code === "DUPLICATE_ATTRIBUTE"
    );
    assert.equal(called, false);
  });

  it("maps 401 session expired and 409 backend duplicate errors cleanly", async () => {
    await assert.rejects(
      () =>
        coreLoadStudentAttributes({
          listAttributes: async () => {
            throw { status: 401, code: "UNAUTHORIZED", message: "Expired" };
          },
        }),
      (err) => err instanceof AttributesServiceError && err.code === "SESSION_EXPIRED"
    );

    await assert.rejects(
      () =>
        coreSyncStudentAttributes(
          {
            previous: createEmptyAttributeMap(),
            next: {
              ...createEmptyAttributeMap(),
              skill: [{ id: "1", label: "Python", notes: "" }],
            },
          },
          {
            createAttribute: async () => {
              throw { status: 409, code: "ATTRIBUTE_ALREADY_EXISTS", message: "Duplicate" };
            },
            patchAttribute: async () => ATTR_SKILL,
            deleteAttribute: async () => {},
          }
        ),
      (err) => err instanceof AttributesServiceError && err.code === "DUPLICATE_ATTRIBUTE"
    );
  });

  it("does not re-POST already-synced attributes on retry after a downstream academic sync failure", async () => {
    let attributePostCount = 0;
    let academicAttempt = 0;

    const initialSavedAttributes = createEmptyAttributeMap();
    const draftAttributes = {
      ...createEmptyAttributeMap(),
      skill: [{ id: "local-1", label: "Python", notes: "2 years" }],
    };

    const attrDeps = {
      createAttribute: async (payload) => {
        attributePostCount += 1;
        return {
          ...ATTR_SKILL,
          label: payload.label,
          notes: payload.notes ?? null,
        };
      },
      patchAttribute: async () => {
        throw new Error("Should not patch unchanged attribute on retry");
      },
      deleteAttribute: async () => {
        throw new Error("Should not delete attribute on retry");
      },
    };

    // Attempt 1: profile + attributes succeed, downstream academic sync fails.
    const firstAttrSync = await coreSyncStudentAttributes(
      { previous: initialSavedAttributes, next: draftAttributes },
      attrDeps
    );
    assert.equal(attributePostCount, 1);
    assert.equal(firstAttrSync.attributes.skill[0].serverId, ATTR_SKILL.id);

    // Preserve attrSync.attributes in savedSnapshot and draft immediately before academics sync.
    const savedAttributesAfterPartialSuccess = firstAttrSync.attributes;
    const draftAttributesAfterPartialSuccess = firstAttrSync.attributes;

    const runAcademicSync = async () => {
      academicAttempt += 1;
      if (academicAttempt === 1) {
        throw new Error("Simulated academic sync network failure");
      }
      return { ok: true };
    };

    await assert.rejects(() => runAcademicSync(), /Simulated academic sync network failure/);

    // Attempt 2 (retry): attributes already have serverIds in both saved & draft -> 0 POSTs.
    const retryAttrSync = await coreSyncStudentAttributes(
      {
        previous: savedAttributesAfterPartialSuccess,
        next: draftAttributesAfterPartialSuccess,
      },
      attrDeps
    );
    assert.equal(attributePostCount, 1);
    assert.equal(retryAttrSync.createdCount, 0);
    assert.equal(retryAttrSync.updatedCount, 0);
    assert.equal(retryAttrSync.deletedCount, 0);
    assert.equal(retryAttrSync.attributes.skill[0].serverId, ATTR_SKILL.id);

    const retryAcadResult = await runAcademicSync();
    assert.deepEqual(retryAcadResult, { ok: true });
  });
});
