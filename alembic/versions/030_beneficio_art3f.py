"""Habilitação independente para benefício de bebidas (art. 3º-F)."""
from alembic import op
import sqlalchemy as sa

revision = "030_beneficio_art3f"
down_revision = "029_fornecedores_uso_consumo"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("empresas", sa.Column("beneficio_art3f", sa.JSON(), nullable=False, server_default=sa.text("'{}'")))


def downgrade():
    op.drop_column("empresas", "beneficio_art3f")
