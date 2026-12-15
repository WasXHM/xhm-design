import { DataTypes, type QueryInterface, type Transaction } from 'sequelize';

export const projectLayoutMigration = {
  id: '005-project-layout',
  async up(queryInterface: QueryInterface, transaction: Transaction) {
    // MySQL DDL commits implicitly; allow a retry after an interrupted backfill.
    const columns = await queryInterface.describeTable('projects');
    if (!columns.viewport_order) {
      await queryInterface.addColumn('projects', 'viewport_order', {
        type: DataTypes.JSON, allowNull: true,
      }, { transaction });
    }
    await queryInterface.sequelize.query(
      "UPDATE projects SET viewport_order = JSON_ARRAY('desktop', 'tablet', 'mobile') WHERE viewport_order IS NULL",
      { transaction },
    );
    // Application inserts use the model default, avoiding version-dependent JSON DEFAULT expressions.
    await queryInterface.changeColumn('projects', 'viewport_order', {
      type: DataTypes.JSON, allowNull: false,
    }, { transaction });
  },
};
