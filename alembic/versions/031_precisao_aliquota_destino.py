"""Preserva a alíquota de destino na persistência e na regeneração."""
from alembic import op
import sqlalchemy as sa

revision = "031_precisao_aliquota_destino"
down_revision = "030_beneficio_art3f"
branch_labels = None
depends_on = None


def upgrade():
    with op.batch_alter_table("notas_fiscais_processadas") as batch:
        batch.alter_column("a_dst_resolvida", existing_type=sa.Numeric(6, 4),
                           type_=sa.Numeric(10, 8), existing_nullable=False)


def downgrade():
    # Atenção: a reversão reduz a precisão de resultados fiscais novos.
    with op.batch_alter_table("notas_fiscais_processadas") as batch:
        batch.alter_column("a_dst_resolvida", existing_type=sa.Numeric(10, 8),
                           type_=sa.Numeric(6, 4), existing_nullable=False)
