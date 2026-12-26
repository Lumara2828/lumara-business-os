"""Qualidade dos lotes: quarentena, aprovação e rejeição, com registo de controlos.

Os lotes que já existem ficam «aprovado» para não parar as vendas; não têm nenhum controlo
registado e a interface diz isso mesmo.

Revision ID: 0014
Revises: 0013
"""
import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "0014"
down_revision = "0013"
branch_labels = None
depends_on = None


def _enum(nome):
    return sa.Enum("quarentena", "aprovado", "rejeitado", name=nome, native_enum=False, create_constraint=True, length=40)


def upgrade() -> None:
    op.add_column("lotes", sa.Column("estado_qualidade", _enum("estado_qualidade_lote"), nullable=False, server_default="aprovado"))
    op.create_index("ix_lotes_estado_qualidade", "lotes", ["estado_qualidade"])
    op.create_table(
        "controlos_qualidade",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("lote_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("lotes.id"), nullable=False),
        sa.Column("decisao", _enum("decisao_qualidade"), nullable=True),
        sa.Column("ph", sa.Numeric(4, 2), nullable=True),
        sa.Column("ph_metodo", sa.String(120), nullable=True),
        sa.Column("ph_nao_aplicavel", sa.Boolean(), nullable=False, server_default="false"),
        sa.Column("aspecto", sa.Text(), nullable=True),
        sa.Column("peso_g", sa.Numeric(10, 2), nullable=True),
        sa.Column("observacoes", sa.Text(), nullable=True),
        sa.Column("registado_por_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("utilizadores.id"), nullable=False),
        sa.Column("criado_em", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.CheckConstraint("ph IS NULL OR (ph >= 0 AND ph <= 14)", name="controlo_ph_valido"),
        sa.CheckConstraint("ph IS NULL OR NOT ph_nao_aplicavel", name="controlo_ph_coerente"),
        sa.CheckConstraint("peso_g IS NULL OR peso_g > 0", name="controlo_peso_positivo"),
    )
    op.create_index("ix_controlos_qualidade_lote_id", "controlos_qualidade", ["lote_id"])
    op.execute("""
        CREATE TRIGGER controlos_qualidade_imutavel
        BEFORE UPDATE OR DELETE ON controlos_qualidade
        FOR EACH ROW EXECUTE FUNCTION impedir_alteracao_historico();
    """)


def downgrade() -> None:
    op.drop_table("controlos_qualidade")
    op.drop_index("ix_lotes_estado_qualidade", table_name="lotes")
    op.drop_column("lotes", "estado_qualidade")
