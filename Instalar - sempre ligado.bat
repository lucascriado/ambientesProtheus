@echo off
REM Deixa o Criador de Ambientes sempre ligado em http://localhost:18150 (inicia no logon, sem UAC)
REM e cria o atalho "Criador de Ambientes" na Area de Trabalho. Pede administrador uma vez.
call "%~dp0CriadorAmbientes.bat" instalar
