@echo off
setlocal
set JAR=%TEMP%\r7-ui-jar.txt
if exist "%JAR%" del /q "%JAR%"
curl.exe -s -c "%JAR%" -o NUL --max-time 10 "http://127.0.0.1:3103/metaontoos-platform/auth/dev-login"
for %%P in ("/workbench/ontology/model" "/workbench/data/catalog" "/workbench/ai/knowledge" "/workbench/ai/employees" "/workbench/application" "/workbench/shared" "/workbench") do (
  echo === %%P
  curl.exe -s -b "%JAR%" -D - -o NUL -H "Accept: text/html" --max-time 10 "http://127.0.0.1:3103%%~P" | findstr /R /C:"^HTTP/1.1" /C:"^Location:"
)
