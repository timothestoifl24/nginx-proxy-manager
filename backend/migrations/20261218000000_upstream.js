import { migrate as logger } from "../logger.js";

const migrateName = "upstream";

/**
 * Migrate
 * Adds the upstream table for load balancing groups, and lets a proxy host forward to one
 *
 * @see http://knexjs.org/#Schema
 *
 * @param   {Object} knex
 * @returns {Promise}
 */
const up = (knex) => {
	logger.info(`[${migrateName}] Migrating Up...`);

	return knex.schema
		.createTable("upstream", (table) => {
			table.increments().primary();
			table.dateTime("created_on").notNull();
			table.dateTime("modified_on").notNull();
			table.integer("owner_user_id").notNull().unsigned();
			table.integer("is_deleted").notNull().unsigned().defaultTo(0);
			table.string("name").notNull();
			table.string("lb_method").notNull().defaultTo("round_robin");
			table.json("servers").notNull();
			table.json("meta").notNull();
		})
		.then(() => {
			logger.info(`[${migrateName}] upstream Table created`);

			return knex.schema.alterTable("proxy_host", (table) => {
				table.integer("upstream_id").notNull().unsigned().defaultTo(0);
			});
		})
		.then(() => {
			logger.info(`[${migrateName}] proxy_host Table altered`);
		});
};

/**
 * Undo Migrate
 *
 * @param   {Object} knex
 * @returns {Promise}
 */
const down = (knex) => {
	logger.info(`[${migrateName}] Migrating Down...`);

	return knex.schema
		.alterTable("proxy_host", (table) => {
			table.dropColumn("upstream_id");
		})
		.then(() => {
			logger.info(`[${migrateName}] proxy_host Table altered`);
			return knex.schema.dropTable("upstream");
		})
		.then(() => {
			logger.info(`[${migrateName}] upstream Table dropped`);
		});
};

export { up, down };
