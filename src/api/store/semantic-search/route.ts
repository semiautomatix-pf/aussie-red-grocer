import { MedusaResponse, MedusaStoreRequest } from "@medusajs/framework/http";
import { HttpTypes } from "@medusajs/framework/types";
import {
  ContainerRegistrationKeys,
  QueryContext,
} from "@medusajs/framework/utils";
import { defaultStoreProductFields } from "@medusajs/medusa/api/store/products/query-config";
import { wrapProductsWithTaxPrices } from "@medusajs/medusa/api/store/products/helpers";
import OpenAI from "openai";
import pg from "pg";

// DB + OpenAI clients
const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL,
});

const openai = new OpenAI({
  apiKey: process.env.OPENAI_API_KEY!,
});

const DEFAULT_MAX_DISTANCE = 1.3;
const graphProductFields = Array.from(
  new Set(
    defaultStoreProductFields
      .map((field) => {
        if (field.startsWith("*")) {
          const normalized = field.replace(/^[*]/, "");
          return normalized ? `${normalized}.*` : undefined;
        }

        if (field.endsWith(".*")) {
          return field;
        }

        return field;
      })
      .filter((field): field is string => Boolean(field)),
  ),
);

if (!graphProductFields.includes("id")) {
  graphProductFields.push("id");
}

export async function GET(req: MedusaStoreRequest, res: MedusaResponse) {
  const q = (req.query.q as string)?.trim();
  if (!q) {
    return res.json({ products: [], count: 0, offset: 0, limit: 0 });
  }

  const limitParam = Number(req.query.limit);
  const limit = Number.isFinite(limitParam)
    ? Math.min(Math.max(Math.floor(limitParam), 1), 20)
    : 10;

  const thresholdParam = Number(req.query.threshold);
  const maxDistance = Number.isFinite(thresholdParam)
    ? Math.max(thresholdParam, 0)
    : DEFAULT_MAX_DISTANCE;

  // 1) Embed the query with OpenAI
  const emb = await openai.embeddings.create({
    model: "text-embedding-3-small",
    input: q,
  });
  const vec = emb.data[0].embedding; // number[]

  // pgvector expects [0.1,0.2,...] as text
  const vecLiteral = `[${vec.join(",")}]`;

  const client = await pool.connect();
  try {
    // 2) Vector search against the product table
    const { rows } = await client.query(
      `
        SELECT
          id,
          embedding <-> $1::vector AS distance
        FROM product
        WHERE embedding IS NOT NULL
          AND embedding <-> $1::vector <= $2
        ORDER BY embedding <-> $1::vector
        LIMIT ${limit}
      `,
      [vecLiteral, maxDistance],
    );

    if (!rows.length) {
      return res.json({ products: [], count: 0, offset: 0, limit });
    }

    const productIds = rows.map((row) => row.id);
    const medusaQuery = req.scope.resolve(ContainerRegistrationKeys.QUERY);

    const context: Record<string, unknown> = {};
    if (req.pricingContext) {
      context["variants"] ??= {};
      (context["variants"] as Record<string, unknown>)["calculated_price"] =
        QueryContext(req.pricingContext);
    }

    const { data: productsData = [] } = await medusaQuery.graph({
      entity: "product",
      fields: graphProductFields,
      filters: {
        id: productIds,
      },
      pagination: {
        take: productIds.length,
      },
      context,
    });

    const products = productsData as unknown as HttpTypes.StoreProduct[];

    await wrapProductsWithTaxPrices(req, products);

    const productsById = new Map(
      products.map((product) => [product.id, product]),
    );
    const orderedProducts = rows
      .map(({ id }) => productsById.get(id))
      .filter((product): product is (typeof products)[number] =>
        Boolean(product),
      );

    return res.json({
      products: orderedProducts,
      count: orderedProducts.length,
      offset: 0,
      limit,
    });
  } finally {
    client.release();
  }
}
