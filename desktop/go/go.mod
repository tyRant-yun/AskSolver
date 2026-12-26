module asksolver.local/integration

go 1.24.0

require (
	asksolver.local/jobs v0.0.0
	asksolver.local/storage v0.0.0
)

replace asksolver.local/jobs => ./jobs
replace asksolver.local/storage => ./storage
