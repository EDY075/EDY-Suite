#Include "protheus.ch"
#Include "restful.ch"

// Conferencia isolada de uma parcela, sem acesso a tabelas.
WSRESTFUL EDYADV DESCRIPTION "Conferencia de total em centavos"
    WSDATA qtd AS STRING OPTIONAL
    WSDATA unitario AS STRING OPTIONAL
    WSDATA total AS STRING OPTIONAL
    WSMETHOD GET conferir DESCRIPTION "Conferir parcela" WSSYNTAX "/conferir" PATH "conferir" PRODUCES APPLICATION_JSON
END WSRESTFUL

WSMETHOD GET conferir WSRECEIVE qtd, unitario, total WSREST EDYADV
    Local oResult := JsonObject():New()
    Local nTotal := 0

    oResult["status"] := "invalid"
    If ValidNum(::qtd, 6) .And. ValidNum(::unitario, 6) .And. ValidNum(::total, 12)
        nTotal := Val(::qtd) * Val(::unitario)
        oResult["status"] := IIf(nTotal == Val(::total), "ok", "mismatch")
        oResult["expected"] := nTotal
    EndIf
    ::SetContentType("application/json")
    ::SetResponse(oResult:ToJson())
Return .T.

Static Function ValidNum(cText, nMax)
    Local nIndex := 0
    If ValType(cText) <> "C"
        Return .F.
    EndIf
    If Empty(cText) .Or. Len(cText) > nMax .Or. Left(cText, 1) == "0"
        Return .F.
    EndIf
    For nIndex := 1 To Len(cText)
        If !(SubStr(cText, nIndex, 1) $ "0123456789")
            Return .F.
        EndIf
    Next nIndex
Return .T.
