import { describe, expect, it } from "vitest";

import { MIN_FINETUNE_STRENGTH } from "./music-finetune-constants";
import {
  buildFinetuneListQuery,
  mapProviderFinetune,
  mapProviderFinetuneListPage,
  musicFinetuneCreateRequestSchema,
  musicFinetuneListFilterSchema,
  musicFinetuneSelectionSchema,
  musicFinetuneSetSelectionRequestSchema,
  musicFinetuneUpdateRequestSchema,
  normalizeFinetuneStrength,
  storedMusicFinetuneSelectionSchema,
} from "./music-finetune-schema";

const REQUEST_ID = "00000000-0000-4000-8000-000000000001";

describe("music-finetune-schema", () => {
  it("maps provider finetune objects from snake_case", () => {
    const mapped = mapProviderFinetune({
      id: "ft_123",
      name: "Indie Guitar Bed",
      primary_genre: "indie rock",
      tags: ["warm", "guitar"],
      status: "completed",
      training_progress: 1,
      visibility: "workspace",
      created_by: "self",
      created_at: "2026-09-05T12:00:00.000Z",
    });

    expect(mapped).toEqual({
      id: "ft_123",
      name: "Indie Guitar Bed",
      primaryGenre: "indie rock",
      tags: ["warm", "guitar"],
      status: "completed",
      trainingProgress: 1,
      visibility: "workspace",
      createdBy: "self",
      createdAt: "2026-09-05T12:00:00.000Z",
    });
  });

  it("maps paginated list pages and rejects invalid entries", () => {
    const page = mapProviderFinetuneListPage({
      finetunes: [
        {
          id: "ft_ok",
          name: "Valid Profile",
          primary_genre: "ambient",
          tags: [],
          status: "pending",
          visibility: "private",
          created_by: "self",
        },
        { id: "", name: "bad" },
      ],
      has_more: true,
      next_cursor: "cursor-2",
    });

    expect(page).toEqual({
      finetunes: [
        {
          id: "ft_ok",
          name: "Valid Profile",
          primaryGenre: "ambient",
          tags: [],
          status: "pending",
          visibility: "private",
          createdBy: "self",
        },
      ],
      hasMore: true,
      nextCursor: "cursor-2",
    });
  });

  it("maps nullable provider fields to undefined", () => {
    expect(
      mapProviderFinetune({
        id: "ft_curated",
        name: "Curated Bed",
        primary_genre: null,
        tags: [],
        status: "completed",
        visibility: "public",
        created_by: "elevenlabs",
        failure_reason: null,
      }),
    ).toEqual({
      id: "ft_curated",
      name: "Curated Bed",
      tags: [],
      status: "completed",
      visibility: "public",
      createdBy: "elevenlabs",
    });
  });

  it("builds bounded list query params", () => {
    const params = buildFinetuneListQuery(
      musicFinetuneListFilterSchema.parse({
        pageSize: 25,
        createdBy: "workspace",
        visibility: "public",
        sort: "name",
        sortDirection: "asc",
        cursor: "abc",
      }),
    );

    expect(params.toString()).toBe(
      "page_size=25&sort=name&sort_direction=asc&cursor=abc&created_by=workspace&visibility=public",
    );
  });

  it("validates create/update/selection bounds", () => {
    expect(() =>
      musicFinetuneCreateRequestSchema.parse({
        requestId: REQUEST_ID,
        name: "abc",
        primaryGenre: "rock",
        confirmOwnership: true,
        confirmTrainingCost: true,
      }),
    ).toThrow();

    expect(
      musicFinetuneUpdateRequestSchema.parse({
        id: "ft_123",
        name: "Updated Name",
      }).name,
    ).toBe("Updated Name");

    expect(
      musicFinetuneUpdateRequestSchema.parse({
        id: "ft_123",
        primaryGenre: "Updated Genre",
      }).primaryGenre,
    ).toBe("Updated Genre");

    expect(
      musicFinetuneSelectionSchema.parse({
        finetuneId: "ft_123",
        strength: 0.75,
      }),
    ).toEqual({
      finetuneId: "ft_123",
      strength: 0.75,
    });

    expect(() =>
      musicFinetuneSelectionSchema.parse({
        finetuneId: "ft_123",
        strength: 0,
      }),
    ).toThrow();

    expect(() =>
      musicFinetuneSetSelectionRequestSchema.parse({
        finetuneId: "ft_123",
        strength: 0.04,
      }),
    ).toThrow();

    expect(
      musicFinetuneSelectionSchema.parse({
        finetuneId: "ft_123",
        strength: MIN_FINETUNE_STRENGTH,
      }).strength,
    ).toBe(MIN_FINETUNE_STRENGTH);
  });

  it("normalizes legacy stored strengths below the provider minimum", () => {
    expect(normalizeFinetuneStrength(0)).toBe(MIN_FINETUNE_STRENGTH);
    expect(
      storedMusicFinetuneSelectionSchema.parse({
        finetuneId: "ft_123",
        strength: 0,
      }),
    ).toEqual({
      finetuneId: "ft_123",
      strength: MIN_FINETUNE_STRENGTH,
    });
  });
});
