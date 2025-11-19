import { CreateInventoryLevelInput, ExecArgs } from "@medusajs/framework/types";
import {
  ContainerRegistrationKeys,
  Modules,
  ProductStatus,
} from "@medusajs/framework/utils";
import {
  createApiKeysWorkflow,
  createInventoryLevelsWorkflow,
  createProductCategoriesWorkflow,
  createProductsWorkflow,
  createRegionsWorkflow,
  createSalesChannelsWorkflow,
  createShippingOptionsWorkflow,
  createShippingProfilesWorkflow,
  createStockLocationsWorkflow,
  createTaxRegionsWorkflow,
  linkSalesChannelsToApiKeyWorkflow,
  linkSalesChannelsToStockLocationWorkflow,
  updateStoresStep,
  updateStoresWorkflow,
} from "@medusajs/medusa/core-flows";
import {
  createWorkflow,
  transform,
  WorkflowResponse,
} from "@medusajs/framework/workflows-sdk";

const updateStoreCurrencies = createWorkflow(
  "update-store-currencies",
  (input: {
    supported_currencies: { currency_code: string; is_default?: boolean }[];
    store_id: string;
  }) => {
    const normalizedInput = transform({ input }, (data) => {
      return {
        selector: { id: data.input.store_id },
        update: {
          supported_currencies: data.input.supported_currencies.map(
            (currency) => {
              return {
                currency_code: currency.currency_code,
                is_default: currency.is_default ?? false,
              };
            }
          ),
        },
      };
    });

    const stores = updateStoresStep(normalizedInput);

    return new WorkflowResponse(stores);
  }
);

export default async function seedDemoData({ container }: ExecArgs) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER);
  const link = container.resolve(ContainerRegistrationKeys.LINK);
  const query = container.resolve(ContainerRegistrationKeys.QUERY);
  const fulfillmentModuleService = container.resolve(Modules.FULFILLMENT);
  const salesChannelModuleService = container.resolve(Modules.SALES_CHANNEL);
  const storeModuleService = container.resolve(Modules.STORE);

  const countries = ["au"];

  logger.info("Seeding store data...");
  const [store] = await storeModuleService.listStores();
  let defaultSalesChannel = await salesChannelModuleService.listSalesChannels({
    name: "Default Sales Channel",
  });

  if (!defaultSalesChannel.length) {
    // create the default sales channel
    const { result: salesChannelResult } = await createSalesChannelsWorkflow(
      container
    ).run({
      input: {
        salesChannelsData: [
          {
            name: "Default Sales Channel",
          },
        ],
      },
    });
    defaultSalesChannel = salesChannelResult;
  }

  await updateStoreCurrencies(container).run({
    input: {
      store_id: store.id,
      supported_currencies: [
        {
          currency_code: "aud",
          is_default: true,
        },
      ],
    },
  });

  await updateStoresWorkflow(container).run({
    input: {
      selector: { id: store.id },
      update: {
        default_sales_channel_id: defaultSalesChannel[0].id,
      },
    },
  });
  logger.info("Seeding region data...");
  const { result: regionResult } = await createRegionsWorkflow(container).run({
    input: {
      regions: [
        {
          name: "Australia",
          currency_code: "aud",
          countries,
          payment_providers: ["pp_system_default"],
        },
      ],
    },
  });
  const region = regionResult[0];
  logger.info("Finished seeding regions.");

  logger.info("Seeding tax regions...");
  await createTaxRegionsWorkflow(container).run({
    input: countries.map((country_code) => ({
      country_code,
      provider_id: "tp_system",
    })),
  });
  logger.info("Finished seeding tax regions.");

  logger.info("Seeding stock location data...");
  const { result: stockLocationResult } = await createStockLocationsWorkflow(
    container
  ).run({
    input: {
      locations: [
        {
          name: "Australia Warehouse",
          address: {
            address_1: "100 George St",
            city: "Sydney",
            country_code: "AU",
            postal_code: "2000",
            province: "NSW",
          },
        },
      ],
    },
  });
  const stockLocation = stockLocationResult[0];

  await updateStoresWorkflow(container).run({
    input: {
      selector: { id: store.id },
      update: {
        default_location_id: stockLocation.id,
      },
    },
  });

  await link.create({
    [Modules.STOCK_LOCATION]: {
      stock_location_id: stockLocation.id,
    },
    [Modules.FULFILLMENT]: {
      fulfillment_provider_id: "manual_manual",
    },
  });

  logger.info("Seeding fulfillment data...");
  const shippingProfiles = await fulfillmentModuleService.listShippingProfiles({
    type: "default",
  });
  let shippingProfile = shippingProfiles.length ? shippingProfiles[0] : null;

  if (!shippingProfile) {
    const { result: shippingProfileResult } =
      await createShippingProfilesWorkflow(container).run({
        input: {
          data: [
            {
              name: "Default Shipping Profile",
              type: "default",
            },
          ],
        },
      });
    shippingProfile = shippingProfileResult[0];
  }

  const fulfillmentSet = await fulfillmentModuleService.createFulfillmentSets({
    name: "Australia Warehouse delivery",
    type: "shipping",
    service_zones: [
      {
        name: "Australia",
        geo_zones: [
          {
            country_code: "au",
            type: "country",
          },
        ],
      },
    ],
  });

  await link.create({
    [Modules.STOCK_LOCATION]: {
      stock_location_id: stockLocation.id,
    },
    [Modules.FULFILLMENT]: {
      fulfillment_set_id: fulfillmentSet.id,
    },
  });

  await createShippingOptionsWorkflow(container).run({
    input: [
      {
        name: "Standard Shipping",
        price_type: "flat",
        provider_id: "manual_manual",
        service_zone_id: fulfillmentSet.service_zones[0].id,
        shipping_profile_id: shippingProfile.id,
        type: {
          label: "Standard",
          description: "Ship in 2-3 days.",
          code: "standard",
        },
        prices: [
          {
            currency_code: "aud",
            amount: 10,
          },
          {
            region_id: region.id,
            amount: 10,
          },
        ],
        rules: [
          {
            attribute: "enabled_in_store",
            value: "true",
            operator: "eq",
          },
          {
            attribute: "is_return",
            value: "false",
            operator: "eq",
          },
        ],
      },
      {
        name: "Express Shipping",
        price_type: "flat",
        provider_id: "manual_manual",
        service_zone_id: fulfillmentSet.service_zones[0].id,
        shipping_profile_id: shippingProfile.id,
        type: {
          label: "Express",
          description: "Ship in 24 hours.",
          code: "express",
        },
        prices: [
          {
            currency_code: "aud",
            amount: 10,
          },
          {
            region_id: region.id,
            amount: 10,
          },
        ],
        rules: [
          {
            attribute: "enabled_in_store",
            value: "true",
            operator: "eq",
          },
          {
            attribute: "is_return",
            value: "false",
            operator: "eq",
          },
        ],
      },
    ],
  });
  logger.info("Finished seeding fulfillment data.");

  await linkSalesChannelsToStockLocationWorkflow(container).run({
    input: {
      id: stockLocation.id,
      add: [defaultSalesChannel[0].id],
    },
  });
  logger.info("Finished seeding stock location data.");

  logger.info("Seeding publishable API key data...");
  const { result: publishableApiKeyResult } = await createApiKeysWorkflow(
    container
  ).run({
    input: {
      api_keys: [
        {
          title: "Webshop",
          type: "publishable",
          created_by: "",
        },
      ],
    },
  });
  const publishableApiKey = publishableApiKeyResult[0];

  await linkSalesChannelsToApiKeyWorkflow(container).run({
    input: {
      id: publishableApiKey.id,
      add: [defaultSalesChannel[0].id],
    },
  });
  logger.info("Finished seeding publishable API key data.");

  logger.info("Seeding product data...");

  const { result: categoryResult } = await createProductCategoriesWorkflow(
    container
  ).run({
    input: {
      product_categories: [
        {
          name: "Pantry Essentials",
          is_active: true,
        },
        {
          name: "Sauces & Preserves",
          is_active: true,
        },
        {
          name: "Cheese & Dairy",
          is_active: true,
        },
        {
          name: "Fresh Produce",
          is_active: true,
        },
        {
          name: "Butcher & Deli",
          is_active: true,
        },
      ],
    },
  });

  const getCategoryId = (name: string) =>
    categoryResult.find((cat) => cat.name === name)!.id;

  await createProductsWorkflow(container).run({
    input: {
      products: [
        {
          title: "Bronze-Cut Spaghetti",
          category_ids: [getCategoryId("Pantry Essentials")],
          description:
            "Slow-dried durum wheat spaghetti with a porous bronze-cut texture that helps hearty Bolognese cling to every strand.",
          handle: "bronze-cut-spaghetti",
          weight: 500,
          status: ProductStatus.PUBLISHED,
          shipping_profile_id: shippingProfile.id,
          images: [
            {
              url: "https://images.unsplash.com/photo-1528731708534-816fe59f90ab?auto=format&fit=crop&w=1200&q=80",
            },
            {
              url: "https://images.unsplash.com/photo-1506354666786-959d6d497f1a?auto=format&fit=crop&w=1200&q=80",
            },
          ],
          options: [
            {
              title: "Pack Size",
              values: ["500g", "1kg"],
            },
          ],
          variants: [
            {
              title: "500g",
              sku: "PASTA-SPAG-500",
              options: {
                "Pack Size": "500g",
              },
              prices: [
                {
                  amount: 7.9,
                  currency_code: "aud",
                },
              ],
            },
            {
              title: "1kg",
              sku: "PASTA-SPAG-1KG",
              options: {
                "Pack Size": "1kg",
              },
              prices: [
                {
                  amount: 12.9,
                  currency_code: "aud",
                },
              ],
            },
          ],
          sales_channels: [
            {
              id: defaultSalesChannel[0].id,
            },
          ],
        },
        {
          title: "Tuscan Extra Virgin Olive Oil",
          category_ids: [getCategoryId("Pantry Essentials")],
          description:
            "Peppery cold-pressed olive oil from small Tuscan groves—use it to bloom soffritto aromatics or finish the dish.",
          handle: "tuscan-extra-virgin-olive-oil",
          weight: 1000,
          status: ProductStatus.PUBLISHED,
          shipping_profile_id: shippingProfile.id,
          images: [
            {
              url: "https://images.unsplash.com/photo-1505576399279-565b52d4ac71?auto=format&fit=crop&w=1200&q=80",
            },
          ],
          options: [
            {
              title: "Bottle Size",
              values: ["500ml", "1L"],
            },
          ],
          variants: [
            {
              title: "500ml Bottle",
              sku: "OIL-TUSCAN-500",
              options: {
                "Bottle Size": "500ml",
              },
              prices: [
                {
                  amount: 19.9,
                  currency_code: "aud",
                },
              ],
            },
            {
              title: "1L Bottle",
              sku: "OIL-TUSCAN-1L",
              options: {
                "Bottle Size": "1L",
              },
              prices: [
                {
                  amount: 34.9,
                  currency_code: "aud",
                },
              ],
            },
          ],
          sales_channels: [
            {
              id: defaultSalesChannel[0].id,
            },
          ],
        },
        {
          title: "San Marzano Whole Tomatoes",
          category_ids: [getCategoryId("Sauces & Preserves")],
          description:
            "DOP-certified plum tomatoes packed with basil leaves for the sweet acidity a proper ragù needs.",
          handle: "san-marzano-whole-tomatoes",
          weight: 400,
          status: ProductStatus.PUBLISHED,
          shipping_profile_id: shippingProfile.id,
          images: [
            {
              url: "https://images.unsplash.com/photo-1457530378978-8bac673b8062?auto=format&fit=crop&w=1200&q=80",
            },
          ],
          options: [
            {
              title: "Can Size",
              values: ["400g"],
            },
          ],
          variants: [
            {
              title: "400g Can",
              sku: "TOM-SANMARZANO-400",
              options: {
                "Can Size": "400g",
              },
              prices: [
                {
                  amount: 6.5,
                  currency_code: "aud",
                },
              ],
            },
          ],
          sales_channels: [
            {
              id: defaultSalesChannel[0].id,
            },
          ],
        },
        {
          title: "Rustic Passata Sauce",
          category_ids: [getCategoryId("Sauces & Preserves")],
          description:
            "Silky strained tomatoes simmered with sea salt for topping up sauce pots without diluting flavor.",
          handle: "rustic-passata",
          weight: 700,
          status: ProductStatus.PUBLISHED,
          shipping_profile_id: shippingProfile.id,
          images: [
            {
              url: "https://images.unsplash.com/photo-1504674900247-0877df9cc836?auto=format&fit=crop&w=1200&q=80",
            },
          ],
          options: [
            {
              title: "Bottle Size",
              values: ["720ml"],
            },
          ],
          variants: [
            {
              title: "720ml Bottle",
              sku: "PASSATA-RUSTIC-720",
              options: {
                "Bottle Size": "720ml",
              },
              prices: [
                {
                  amount: 7.2,
                  currency_code: "aud",
                },
              ],
            },
          ],
          sales_channels: [
            {
              id: defaultSalesChannel[0].id,
            },
          ],
        },
        {
          title: "Parmigiano Reggiano DOP",
          category_ids: [getCategoryId("Cheese & Dairy")],
          description:
            "24-month Parmigiano wedges ready for grating over steaming plates of spaghetti Bolognese.",
          handle: "parmigiano-reggiano",
          weight: 200,
          status: ProductStatus.PUBLISHED,
          shipping_profile_id: shippingProfile.id,
          images: [
            {
              url: "https://images.unsplash.com/photo-1543357480-c60d40007a5b?auto=format&fit=crop&w=1200&q=80",
            },
          ],
          options: [
            {
              title: "Wedge Size",
              values: ["200g", "400g"],
            },
          ],
          variants: [
            {
              title: "200g Wedge",
              sku: "PARM-200",
              options: {
                "Wedge Size": "200g",
              },
              prices: [
                {
                  amount: 12.5,
                  currency_code: "aud",
                },
              ],
            },
            {
              title: "400g Wedge",
              sku: "PARM-400",
              options: {
                "Wedge Size": "400g",
              },
              prices: [
                {
                  amount: 23.9,
                  currency_code: "aud",
                },
              ],
            },
          ],
          sales_channels: [
            {
              id: defaultSalesChannel[0].id,
            },
          ],
        },
        {
          title: "Fresh Genovese Basil",
          category_ids: [getCategoryId("Fresh Produce")],
          description:
            "Fragrant basil bunches harvested at dawn—tear over plated bowls for brightness.",
          handle: "fresh-genovese-basil",
          weight: 50,
          status: ProductStatus.PUBLISHED,
          shipping_profile_id: shippingProfile.id,
          images: [
            {
              url: "https://images.unsplash.com/photo-1476513501376-1c97f3f43f2f?auto=format&fit=crop&w=1200&q=80",
            },
          ],
          options: [
            {
              title: "Bunch Size",
              values: ["Single"],
            },
          ],
          variants: [
            {
              title: "Single Bunch",
              sku: "HERB-BASIL-BUNCH",
              options: {
                "Bunch Size": "Single",
              },
              prices: [
                {
                  amount: 4.5,
                  currency_code: "aud",
                },
              ],
            },
          ],
          sales_channels: [
            {
              id: defaultSalesChannel[0].id,
            },
          ],
        },
        {
          title: "Soffritto Vegetable Mix",
          category_ids: [getCategoryId("Fresh Produce")],
          description:
            "Pre-diced carrot, celery, and onion base—saves prep time while keeping that sweet soffritto depth.",
          handle: "soffritto-vegetable-mix",
          weight: 300,
          status: ProductStatus.PUBLISHED,
          shipping_profile_id: shippingProfile.id,
          images: [
            {
              url: "https://images.unsplash.com/photo-1464965911861-746a04b4bca6?auto=format&fit=crop&w=1200&q=80",
            },
          ],
          options: [
            {
              title: "Tray Size",
              values: ["300g"],
            },
          ],
          variants: [
            {
              title: "300g Tray",
              sku: "VEG-SOFFRITTO-TRIO",
              options: {
                "Tray Size": "300g",
              },
              prices: [
                {
                  amount: 5.5,
                  currency_code: "aud",
                },
              ],
            },
          ],
          sales_channels: [
            {
              id: defaultSalesChannel[0].id,
            },
          ],
        },
        {
          title: "Grass-Fed Beef Mince",
          category_ids: [getCategoryId("Butcher & Deli")],
          description:
            "Coarse-ground Australian beef chuck with enough fat to stay juicy through long simmers.",
          handle: "grass-fed-beef-mince",
          weight: 500,
          status: ProductStatus.PUBLISHED,
          shipping_profile_id: shippingProfile.id,
          images: [
            {
              url: "https://images.unsplash.com/photo-1608039829574-06a29fdda750?auto=format&fit=crop&w=1200&q=80",
            },
          ],
          options: [
            {
              title: "Pack Size",
              values: ["500g", "1kg"],
            },
          ],
          variants: [
            {
              title: "500g Pack",
              sku: "BEEF-MINCE-500",
              options: {
                "Pack Size": "500g",
              },
              prices: [
                {
                  amount: 13.9,
                  currency_code: "aud",
                },
              ],
            },
            {
              title: "1kg Pack",
              sku: "BEEF-MINCE-1KG",
              options: {
                "Pack Size": "1kg",
              },
              prices: [
                {
                  amount: 25.9,
                  currency_code: "aud",
                },
              ],
            },
          ],
          sales_channels: [
            {
              id: defaultSalesChannel[0].id,
            },
          ],
        },
        {
          title: "Smoked Pancetta Battuto",
          category_ids: [getCategoryId("Butcher & Deli")],
          description:
            "Lightly smoked pancetta cubes that render down to build the savory base of the sauce.",
          handle: "smoked-pancetta-battuto",
          weight: 200,
          status: ProductStatus.PUBLISHED,
          shipping_profile_id: shippingProfile.id,
          images: [
            {
              url: "https://images.unsplash.com/photo-1481931098730-318b6f776db0?auto=format&fit=crop&w=1200&q=80",
            },
          ],
          options: [
            {
              title: "Pack Size",
              values: ["200g"],
            },
          ],
          variants: [
            {
              title: "200g Cubes",
              sku: "PANCETTA-BATTUTO-200",
              options: {
                "Pack Size": "200g",
              },
              prices: [
                {
                  amount: 11.9,
                  currency_code: "aud",
                },
              ],
            },
          ],
          sales_channels: [
            {
              id: defaultSalesChannel[0].id,
            },
          ],
        },
      ],
    },
  });
  logger.info("Finished seeding product data.");


  logger.info("Seeding inventory levels.");

  const { data: inventoryItems } = await query.graph({
    entity: "inventory_item",
    fields: ["id"],
  });

  const inventoryLevels: CreateInventoryLevelInput[] = [];
  for (const inventoryItem of inventoryItems) {
    const inventoryLevel = {
      location_id: stockLocation.id,
      stocked_quantity: 1000000,
      inventory_item_id: inventoryItem.id,
    };
    inventoryLevels.push(inventoryLevel);
  }

  await createInventoryLevelsWorkflow(container).run({
    input: {
      inventory_levels: inventoryLevels,
    },
  });

  logger.info("Finished seeding inventory levels data.");
}
