"""Consulta opcional e somente leitura de um pedido em homologação Protheus."""

from pathlib import Path


def verify_order(config, *, date, company, branch, number, client):
    """O ambiente deve fornecer SIGAFAT, MATA410 e a ação Visualizar."""
    from tir import Webapp

    app = Webapp(str(Path(config).resolve(strict=True)))
    try:
        app.Setup("SIGAFAT", date, company, branch)
        app.Program("MATA410")
        app.SearchBrowse(number)
        app.SetButton("Visualizar")
        app.CheckResult("C5_NUM", number)
        app.CheckResult("C5_CLIENTE", client)
        app.AssertTrue()
    finally:
        app.TearDown()
